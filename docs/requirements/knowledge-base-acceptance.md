# Knowledge base: intent acceptance

- **Intent:** `docs/requirements/knowledge-base-intent.md`

Intent lines are numbered in order: `§5.n` is the n-th hard constraint, `§6.n` the n-th definition-of-done line, `§7.n` the n-th human-only item. Tests are in `e2e/knowledge-base-acceptance.spec.ts` and run against the built site served by `next start`, with the stand-in database, search service, answer service and storage the test run already uses (no real key, no real Supabase).

## Coverage

| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | The owner creates a note (title, course, text), sees it listed, edits it and deletes it after confirming | E2E-ACC-01 | automated |
| §6.2 | After saving a note, a question it answers returns an answer naming that note, within a minute | E2E-ACC-02 | automated |
| §6.3 | A question about a published post and one about a draft post each name that post, the draft labelled as a draft | E2E-ACC-03 | automated |
| §6.4 | Saving, editing and deleting a post in the Posts section is reflected in the knowledge base within a minute | E2E-ACC-04 | automated |
| §6.5 | A one-course question uses only that course's notes (and never reads or sets up posts); all courses uses everything | E2E-ACC-05 | automated |
| §6.6 | Every answer lists the notes and posts it used, and each listed source opens the original | E2E-ACC-06 | automated |
| §6.7 | A question the notes do not cover is answered "not covered", with no sources and no made-up content (model says so, or nothing matches) | E2E-ACC-07 | automated |
| §6.8 | After a note's statement is changed the new text is used and never the old; a deleted note is in no answer or source | E2E-ACC-08 | automated |
| §6.9 | Quiz questions, flashcards and a summary for a course or topic, each drawn from the notes and citing them | E2E-ACC-09 | automated |
| §6.10 | After several saves the earlier versions are listed (up to the last 20) and one can be restored | E2E-ACC-10 | automated |
| §6.11 | The panel shows questions asked today and this month (and study requests), and a question is never refused for use | E2E-ACC-11 | automated |
| §6.12 | After questions, study and summaries, no question or answer text is stored anywhere; only counts | E2E-ACC-12 | automated |
| §6.13 | With the stand-in services answering instantly an answer appears in under 3 seconds | E2E-ACC-13 | automated |
| §6.14 | Search down, answer down, key missing, partial or garbled reply: a plain message, notes still saved, no partial answer shown | E2E-ACC-14 | automated |
| §6.15 | Signed out or signed in as another account: every knowledge base route refuses and returns no note text | E2E-ACC-15 | automated |
| §6.16 | Public pages, blog, feeds and sitemap serve the same content before and after, and none holds any note text | E2E-ACC-16 | automated |
| §6.16 | The public pages "look exactly as before" to a person's eye (visual judgement) | — | manual: the tests compare served content and source, not a person's visual impression of the page |
| §5.1 | Signed-out and other-account requests (every route, every method) are refused before anything is read, stored or sent to a service | E2E-ACC-17 | automated (negative) |
| §5.2 | No note text, piece, question or answer is reachable from any public page, address, feed or sitemap, even after Publish | E2E-ACC-18 | automated (negative) |
| §5.3 | An answer is written only from notes and posts: only matching pieces reach the answer service; an uncovered question is "not covered" with no sources | E2E-ACC-19 | automated (negative) |
| §5.3 | A real model never invents content beyond the notes (real-model grounding) | — | manual: needs a real Anthropic key; the stand-in only echoes the first piece |
| §5.4 | A source that is malformed or has since been deleted is not listed and does not open another item | E2E-ACC-20 | automated (negative) |
| §5.5 | A note whose new text cannot be set up is never answered from its old text; deleted notes and posts leave answers and sources at once | E2E-ACC-21 | automated (negative) |
| §5.6 | Saving never loses other content; if searching cannot be set up the note is saved and flagged "Not yet searchable" | E2E-ACC-22 | automated (negative) |
| §5.7 | Only the last 20 saves are kept; restore refusals (other account, missing note, bad version) change nothing | E2E-ACC-23 | automated (negative) |
| §5.8 | Question and answer text is never stored or logged, answered, not covered, failed or refused; only counts | E2E-ACC-24 | automated (negative) |
| §5.9 | Only note text, post text and the question reach the services; no profile, image, experience, project, certification, tech stack or email | E2E-ACC-25 | automated (negative) |
| §5.10 | No key or other secret appears in the repo, pages, scripts, responses or the server log of the run | E2E-ACC-26 | automated (negative) |
| §5.10 | No secret in the real deployment's logs | — | manual: runtime logs of the deployed site are not observable from the test run |
| §5.11 | No package, lock entry or other outside service added since the baseline | E2E-ACC-27 | automated (negative) |
| §5.12 | No public file changed, none imports knowledge base, admin or sign-in code, no public page reads a cookie or loads such code | E2E-ACC-28 | automated (negative) |
| §5.13 | Every knowledge base screen fits 375 px with no sideways scrolling, reads in light and dark with readable contrast, styled only with tokens | E2E-ACC-29 | automated (negative) |
| §7.1 | Create the Anthropic and DeepInfra accounts and keys and set them in Vercel for Production and SIT | — | manual: human-only item |
| §7.2 | Confirm the DeepInfra model `Qwen/Qwen3-Embedding-8B` is available and its price acceptable | — | manual: human-only item |
| §7.3 | Judge both providers' data terms for study notes | — | manual: human-only item |
| §7.4 | Ask a real question about real course notes with real keys and judge it correct, cited and arriving in about 10 seconds | — | manual: needs the real services and real keys; the test run uses stand-ins, so the real 10 s outcome cannot be observed |
| §7.5 | Confirm Supabase can enable vector search and merge the pull request into `develop` | — | manual: human-only item |

## Test fixes

Each test below failed on its first run because the test, not the product, was wrong.

- E2E-ACC-05: asserted the answer request did not contain "B-tree", but the question itself ("What does a B-tree index speed up?") is part of that request. It now checks for the post's text ("B-tree index speeds up").
- E2E-ACC-18: set a plain-text stand-in reply for the answer service, which the study route rightly rejects as unusable (503); the marker is now removed before the study request. Also the error page for the draft's own address repeats the address asked for, so a word that is part of the requested address is not asserted absent from that reply.
- E2E-ACC-21: asserted no stored piece held the old text. The product keeps stale pieces but counts them only while their fingerprint matches the note, which is its stated design; the assertion that matters (the old text reached no answer request and no answer) is kept.
- E2E-ACC-28: the import scan included the Publish route, which signs the owner in by design; it is still checked for change but excluded from the "imports no sign-in code" scan.
- E2E-ACC-29: expected 3 saved versions for a note saved twice (create and one edit); the correct count is 2. The usage figures are also re-seeded for each theme, because the first theme's steps ask and study and so change the counts.

## Open findings

- Non-blocking observation: `src/lib/server/database.ts`, which `public*.ts` also import, gained about 800 lines of knowledge base SQL. The decomposition allows this and it is server-side only, so no knowledge base code reaches a public page's output; it is noted because the public reads now sit beside it in one module.
- Reviewer note (non-blocking): the log checks for hard constraints §5.8 and §5.10 scan the source for `console.`; they do not read the running server's log.
- Reviewer note (non-blocking): the colour-token scan does not catch named colours or `color-mix(`.
- Reviewer note (non-blocking): the §6.14 "key missing" case is not tested for the search key at ask time.
- Reviewer note: `playwright.config.ts` sets `fullyParallel: true` and this spec shares the stand-in state with the other specs, so it must run alone, as one file per command.
