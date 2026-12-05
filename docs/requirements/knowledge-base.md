# Private study knowledge base: decomposition

- **Intent:** `docs/requirements/knowledge-base-intent.md`
- **Date:** 2026-12-05

## Restatement

Give the owner a private place in the admin panel to keep study notes grouped by course and to ask questions, and generate quizzes, flashcards and summaries, that are answered only from those notes and the owner's blog posts, each answer naming the notes or posts it used, with nothing visible on the public site (matches intent §1).

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/lib/admin/sections.ts`, `src/app/components/admin/AdminPanel.tsx`, `PanelNav.tsx` | write | A new "Knowledge base" section in the menu (not on the phone bar). Verified: `ADMIN_SECTIONS` lists eight sections, none for notes. |
| `src/app/components/admin/` (new screens: notes list and editor, Ask, Study, usage line) | write | New admin-only components. They reuse `HistoryPanel.tsx`, `SaveIndicator.tsx`, `LeaveGuard.tsx`, `useAutosave.ts`, the confirm-delete pattern and `panel.module.css`; they never reach a public page. |
| `src/lib/admin/` (new note, ask and study rules and browser stores) | write | Same split as the other sections: browser-side rules and stores here, never imported by public code. |
| `src/lib/server/` (new note store, chunker, embedding client, retrieval, Claude client, usage store, their SQL files) | write | Server-only modules; all provider calls go through plain `fetch`. `SUPABASE_*`-style single-file reading of a secret applies: each new key is read in one file. |
| `src/lib/server/database.ts`, `src/lib/server/standin.ts` | write | New record kinds for the Postgres connection and the stand-in file the test run uses (the connection setting set to a `stand-in:` value). The stand-in never runs SQL, so it needs its own similarity search. |
| `src/lib/server/historySql.ts`, `historyStore.ts`, `src/lib/admin/history.ts`, `src/app/api/admin/history/route.ts`, `src/app/components/admin/HistoryPanel.tsx` | write | Add notes as one more kind of saved version (`HistoryKind` today is the five list tables, `blog_posts` and `profile`). |
| `src/lib/server/postStore.ts`, `postSql.ts` (`readPostRecords`, `blog_posts.updated_at`) | read | Posts, drafts included, are read from the existing store. The Posts save path is not changed (intent §8). |
| `src/lib/admin/search.ts`, `AdminPanel.tsx` (`openRequest`, `ListScreenHooks.openEntryId`) | read | The existing way the top-bar search opens a post in the Posts section is what a post source link reuses. |
| `src/app/api/admin/knowledge/**` (new) | write | New owner-only routes under `/api/admin/*`, the only route family the gate allows (`scripts/check-task.sh` refuses new routes elsewhere). Each starts with `getPanelState()`. |
| `playwright.config.ts` | write | Per-run stand-in values for the two new keys, so no real provider is called. |
| `supabase/migrations/` (new files) | write | New tables and the vector extension; only through `.github/workflows/database.yml`. |
| `.github/workflows/database.yml` | write | The Validate job's throwaway Postgres is `postgres:17`, which has no vector extension; it needs an image that does. See Decisions 15 and Open findings. |
| `CLAUDE.md`, `Reference.md`, `docs/features/OVERVIEW.md` | write | Settings go from seven to nine, new routes, the one data flow that leaves the site. Approved by intent §4. |
| Public pages, `layout.tsx`, `src/lib/blog/**`, `src/lib/server/public*.ts`, `keptRead.ts`, Publish routes | not touched | Hard constraint: the public site is unchanged and loads no knowledge base code. |

### New surface

Persisted today: profile, images, five list tables, `blog_posts`, `publish_state`, `entry_versions`. Nothing resembles notes.

New, by slice:

- Tables: `kb_notes` (title, course, text, timestamps), `kb_chunks` (one searchable piece: source type note or post, source id, heading path, text, the embedding, model name and size, a version marker of the source), `kb_usage` (a day, a kind, a count; no text). One new kind in the existing `entry_versions` table for note versions.
- Database: the vector extension in the existing Supabase database. No index (intent §8).
- Settings: `DEEPINFRA_API_KEY` (slice 2), `ANTHROPIC_API_KEY` (slice 4). Names only.
- Routes (all dynamic, owner-only): `/api/admin/knowledge/notes/`, `/api/admin/knowledge/search/` (rebuild and per-note status), `/api/admin/knowledge/ask/`, `/api/admin/knowledge/study/`, `/api/admin/knowledge/usage/`. The note history reuses `/api/admin/history/`.
- Screens: a Knowledge base section with Notes, Ask and Study areas and a usage line.
- Modules: chunker (cut on headings, keep the heading path), embedding client (DeepInfra, `Qwen/Qwen3-Embedding-8B`, instruction wording on the question side only), retrieval (meaning plus exact words), answer and study client (Anthropic, Haiku).

### Migration risk

No existing table or stored row changes shape. Everything is new tables, one extension and one new kind of version row, so existing content cannot be damaged. Risks that are new infrastructure, not data risk:

- The extension needs rights on the Supabase project; a free project that has paused shows an error until restored (intent §4).
- The vector size must be at most what the model supports and below the index limit; it is stored with each chunk with the model name so everything can be rebuilt.
- The first question after posts exist must embed every post, which can be slower than the function limit; slice 6 must batch that and offer the same rebuild.
- The migration and the app's own first-use table creation must stay in step (`CLAUDE.md` § Database migrations).

### What already covers part of this

- Owner check before any work: `getPanelState()` in `src/lib/auth.ts`, used by every `/api/admin/*` route.
- List and editor pattern, confirm-delete, save state, autosave and leave guard: `ListEditor.tsx`, `SaveIndicator.tsx`, `useAutosave.ts`, `LeaveGuard.tsx` (features `cms-*`).
- Saved versions, last 20, restore through the normal save: `entry_versions`, `HistoryPanel.tsx`, `/api/admin/history/` (`cms-entry-history`, `cms-profile-history`).
- Test stand-ins for the database and storage (`playwright.config.ts`, `standin.ts`, `storageStandin.ts`).
- Opening a post in the Posts section from elsewhere: the global search's `openRequest` (`cms-global-search`).
- Posts and drafts in the database with `updated_at`: `blog_posts` (`owner-manages-blog-posts`).

Nothing built searches by meaning, calls an AI service or keeps a count of use.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| `study-notes-by-course` | Keep study notes by course | Create, find, edit and delete my study notes, grouped by course | §1; §2.4 note rules, edited note replaces old text; §5 owner-only, not public, 375 px and themes; §6 DoD 1, 15, 16 | 7 | none | None (existing database) |
| `notes-searchable-by-meaning` | Notes become searchable | Know each saved note is searchable, see when it is not yet, and rebuild searching for everything | §2.4 text sent only to the two services; §2.5 note lost or deleted note in answers; §5 note saved first, only note text sent, no secret in repo, no new package; §6 DoD 2 (part), 8 (part), 14 (notes saved) | 7 | `study-notes-by-course` | New env var `DEEPINFRA_API_KEY`; DeepInfra; vector extension and new tables; docs update |
| `study-note-history` | Restore an earlier version of a note | See a note's last 20 saves and restore one | §2.4 last 20 saves; §5 restore through the normal save; §6 DoD 10 | 5 | `study-notes-by-course`, `notes-searchable-by-meaning` | None (existing history table) |
| `ask-notes-with-sources` | Ask a question of my notes | Ask a question and get an answer written from my notes that names them, or a plain "not covered" | §1; §2.2 within about 10 seconds; §2.4 answer rules, outage; §2.5 confident answer, stale note; §5 only owner, answer only from notes, sources open, edit and delete freshness, only note text and question sent, no secret; §6 DoD 2, 6, 7, 8, 13, 14, 15 | 7 | `notes-searchable-by-meaning` | New env var `ANTHROPIC_API_KEY`; Anthropic Claude, Haiku; docs update |
| `ask-within-one-course` | Ask about one course only | Limit a question to one course or ask about everything | §2.4; §6 DoD 5 | 4 | `ask-notes-with-sources` | None |
| `ask-about-blog-posts` | Ask about my blog posts too | Get answers from my published and draft posts, labelled, kept in step with the Posts section | §1; §2.4 posts searchable, drafts labelled, in step; §5 sources open, deleted post never in answers, only post text sent; §6 DoD 3, 4, 6 (posts) | 7 | `ask-notes-with-sources`, `ask-within-one-course` | None (same two services) |
| `question-usage-counts` | See how much I have asked | See how many questions I asked today and this month, with no question or answer stored | §2.4 count only, never refused; §5 never stored; §6 DoD 11, 12 | 6 | `ask-notes-with-sources` | None (new table in existing database) |
| `quiz-and-flashcards-from-notes` | Practice questions from my notes | Generate quiz questions or flashcards for a course or topic, from my notes, with sources | §1; §2.4 study material, same rules, cited; §5 only from notes, only note text sent; §6 DoD 9 (part), 14 | 7 | `ask-within-one-course`, `question-usage-counts` | None |
| `summaries-from-notes` | Summarise a course or topic | Generate a summary of a course or topic from my notes, with sources | §2.4; §6 DoD 9 (part) | 5 | `quiz-and-flashcards-from-notes` | None |

Sizing check (four tests): each slice has one `As a ... I want ... So that ...`; none is estimated above 7 scenarios; each is demonstrable in the running app with the test stand-ins; each adds at most one new table or module boundary (`kb_notes`; `kb_chunks` with its embedding client; the Claude client; `kb_usage`; the study route reuses the Claude client).

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 50 | `study-notes-by-course` | Everything else needs notes to exist; first use of the new section, the owner-only note route and the notes table | pending |
| 51 | `notes-searchable-by-meaning` | Notes must be searchable before any question; carries the vector extension, the embedding service and the migration risk early, and the save-first-then-search rule | pending |
| 52 | `study-note-history` | Needs notes, and its restore must make the restored note searchable again | pending |
| 53 | `ask-notes-with-sources` | The core of the goal; needs searchable notes; carries the Claude service and the "not covered" rule | pending |
| 54 | `ask-within-one-course` | Narrows the question the previous slice answers | pending |
| 55 | `ask-about-blog-posts` | Adds posts to the same search; the course scope must already exist so a one-course question can exclude posts | pending |
| 56 | `question-usage-counts` | Needs a question to count; study requests then record their use through it | pending |
| 57 | `quiz-and-flashcards-from-notes` | Reuses the search, the scope and the usage count | pending |
| 58 | `summaries-from-notes` | Reuses the study route from the previous slice | pending |

The numbers continue the `CLAUDE.md` order table after its last row, 49. In the Coverage, Decisions and Rejected splits sections, "slice 1" to "slice 9" mean the slices in the order of the table above (slice 1 is order 50, slice 9 is order 58).

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5.1 Only the owner can read or change anything; refused before anything is read, stored or sent | Every slice with a route (1, 2, 3, 4, 5, 6, 7, 8, 9); proved end to end by `/agentic-accept` |
| §5.2 No note text, piece, question or answer reachable from any public page, address, feed or sitemap | 1 (notes), 2 (pieces), 4 (answers), 6 (posts), proved by `/agentic-accept` |
| §5.3 Answer only from notes and posts; uncovered question gets "not covered" and no sources | 4, 6; 8 and 9 for study material |
| §5.4 Every listed source opens the original | 4 (notes), 6 (posts), 8 and 9 |
| §5.5 Edited note never shows old text; deleted note or post never in answers or sources | 2 (old pieces removed on save and delete), 4 (notes), 6 (posts), 3 (a restore) |
| §5.6 Saving never loses content; if searching cannot be set up the note is saved and flagged | 1 (save), 2 (flag and rebuild) |
| §5.7 Last 20 saves kept, restore through the normal save | 3 |
| §5.8 Questions and answers never stored; only a count | 7 (and 4, 8, 9 store nothing) |
| §5.9 Only note text, post text and the question are sent | 2, 4, 6, 8, 9 |
| §5.10 No secret in repo, browser, page or log; test run uses stand-ins | 2, 4 (each new key), every later slice that calls a service |
| §5.11 No new package, no other outside service | 2, 4 (plain `fetch`), 8, 9 |
| §5.12 Public site unchanged, loads no knowledge base or admin code | Every slice (no public file is touched); proved by `/agentic-accept` |
| §5.13 375 px, no sideways scrolling, both themes, tokens only | Every slice with a screen (1, 2, 3, 4, 5, 6, 7, 8, 9) |
| DoD 1 Create, list, edit, delete with confirmation | 1 |
| DoD 2 A question the saved note answers names it within a minute | 2, 4 |
| DoD 3 Published and draft post questions name the post; draft labelled | 6 |
| DoD 4 Post save, edit or delete reflected within a minute | 6 |
| DoD 5 One course or everything | 5 |
| DoD 6 Every answer lists the notes and posts used, each opens the original | 4, 6 |
| DoD 7 Uncovered question gets "not covered", no sources | 4 |
| DoD 8 Changed note uses new text; deleted note gone | 2, 4 |
| DoD 9 Quiz, flashcards and a summary from notes, cited | 8, 9 |
| DoD 10 Earlier versions (up to 20) and restore | 3 |
| DoD 11 Questions today and this month | 7 |
| DoD 12 No question or answer text stored; only counts | 7 |
| DoD 13 Under 3 seconds with instant stand-ins | 4 (8 and 9 reuse it) |
| DoD 14 Service down or key missing: plain message, notes saved, nothing partial | 2 (notes saved), 4, 8, 9 |
| DoD 15 Signed out or other account refused, no note text | 1 and every later route |
| DoD 16 Public site, blog, feeds, sitemap unchanged and free of note text | Every slice; proved by `/agentic-accept` |

## Decisions

1. [auto] Course is a free-text label on each note, and the list of courses is the set of labels already used: no separate course table or course screen. Why: one owner, hundreds to a few thousand notes; a table for courses would be a second storage key for no visible gain.
2. [auto] Notes have no draft or published state and are never touched by Publish, the not-live count, the Overview counts or the top-bar search. Why: intent §1 says nothing is public; leaving them out of those lists keeps the public tracking and the Posts section unchanged.
3. [auto] The panel gets one new section, "Knowledge base", in the menu and not on the phone bar, with areas for Notes, Ask and Study; later slices add areas to it. Why: the panel's sections are a fixed list in `sections.ts`; one section avoids a menu entry per feature.
4. [auto] Note history is another kind in the existing `entry_versions` table, last 20, and a restore writes through the normal note save, which also makes the note searchable again. Why: intent §2.4 and the precedent in `cms-entry-history`; no new table.
5. [auto] Saving a note writes the note first; setting up searching comes after and its failure never undoes the save. In the same save, the old searchable pieces of an edited note are removed, so an edited note whose new pieces failed is "not yet searchable" and is not used in answers. Why: intent §5.5 and §5.6; showing old text is worse than showing none.
6. [auto] A key that is not set, or a service that is down, never blocks a save: the note shows "not yet searchable" with a plain message, and a "rebuild searching" action retries every note. Why: intent §4 (missing key), §8 (offer a rebuild).
7. [auto] Pieces are cut on Markdown headings with the heading path stored, the embedding is 1024 numbers (smaller than the model's 4096 and the index limit), no index is built, and the model name and size are stored with each piece. Why: intent §8; search over a few thousand pieces is quick without an index. The spec writer may change the size, within the model's supported sizes.
8. [auto] Search combines meaning with exact words (Postgres full-text) and ranks the two together. Why: intent §8, course notes full of terms and codes. It uses no extra service.
9. [auto] The question side of the embedding carries the model's instruction wording; the note side carries none. Why: intent §8 and the model's documentation; the spec writer follows the documentation, not this line, for the exact wording.
10. [auto] The server reads the Claude stream itself and replies once the answer and its sources are complete; a failure partway shows only the plain message. Why: intent §8 says answers stream, intent §6 DoD 14 says no partial or garbled answer is shown; the second is a definition of done, so it wins. Streaming the text to the browser is left out unless the spec writer can keep DoD 14 true.
11. [auto] An answer that is not covered by the notes is decided from what the search returns: when nothing relevant is found the server answers "not covered" without calling Claude and lists no sources; otherwise Claude is told to answer only from the supplied pieces and to say so when they do not cover it. Why: intent §5.3; the first rule also saves a charge.
12. [auto] Blog posts are embedded and kept in step by comparing each post with its stored piece marker (the post's `updated_at`) when a question is asked and in the rebuild, not by changing the Posts save path. A deleted post's pieces are dropped the same way. Why: intent §8 (Posts and its saving stay as they are); "within a minute" is met because the check runs on the next question.
13. [auto] A question scoped to a course uses only that course's notes and no posts; the default scope, all courses, uses every note and every post. Why: intent §6 DoD 5 ("uses only that course's notes").
14. [auto] Quiz, flashcards and summaries are drawn from notes only, not posts, and carry a course or topic as input. Why: intent §2.4 and DoD 9 say "from their notes".
15. [auto] The Validate job of `database.yml` changes its throwaway Postgres to an image that includes the vector extension, in slice 2, with the migration that needs it. Why: `postgres:17` has no vector extension, so the new migration would fail the pull request's check. The owner should audit this in the pull request (Open findings).
16. [auto] The new tables are created by the migration and also on first use by the app, like the existing ones, including the extension; if the app cannot create them the Knowledge base shows its own plain "could not be loaded" message. Why: `CLAUDE.md` § Database migrations and Content storage.
17. [auto] Use is counted in UTC days and months, one count for each question and one for each study request, shown as two lines; a request that fails before reaching Anthropic is not counted. Why: invariant 4 (UTC); cost follows requests sent; two lines show the spend without a cap.
18. [auto] The test run sets each new key to a `stand-in:` value; a stand-in embedding turns words into numbers deterministically and a stand-in answer service returns text built from the supplied pieces, so no real provider is called and an answer comes back at once. Why: intent §5.10 and §8; the same pattern as the database and storage stand-ins.
19. [auto] Each slice that adds a setting, route or rule updates `CLAUDE.md`, `Reference.md` and `docs/features/OVERVIEW.md` itself, and there is no docs-only slice. Why: intent §4 approves the updates; a slice nobody could act out in the app is not allowed.
20. [auto] The default answer model is Haiku, held in one constant. Why: intent §4.
21. [human: intent §3] Notes come only from typing or pasting; no import of files, slides or photos in any slice.
22. [human: intent §3] No saved conversation history, no spending cap and no refusal of questions; usage is only shown.

## Human-only

- Create the Anthropic and DeepInfra accounts and API keys, and set `ANTHROPIC_API_KEY` and `DEEPINFRA_API_KEY` in Vercel for Production and SIT; the agent never enters a real secret.
- Confirm that the model `Qwen/Qwen3-Embedding-8B` is available on the DeepInfra account at the time of use, and that its price is acceptable.
- Check that both providers' data terms (what they keep, and whether they train on it) are acceptable for study notes; this is a judgement only the owner can make.
- Manual check with real keys: ask a real question about the owner's own course notes and judge that the answer is correct, cited, and arrives in about 10 seconds.
- Confirm the Supabase project can enable vector search, and merge the pull request into `develop`; the migration reaches production only through the existing workflow.

## Rejected splits

- **By layer (database and vector search, then the embedding client, then the Claude client, then the screen):** none of these can be acted out in the app; each becomes a Step of the slice that needs it.
- **One "ask" slice with notes, posts, course scope and freshness:** about 17 scenarios and three storage or module changes; split into slices 4, 5 and 6.
- **A separate "answers stay current after an edit or delete" slice:** it adds no behaviour of its own; the removal of old pieces is in slice 2 and the check that answers follow is two scenarios of slice 4 (notes) and slice 6 (posts).
- **A separate "failure messages" slice:** every slice that calls a service owns its own key-missing and outage scenario (2, 4, 8, 9).
- **Quiz, flashcards and summary in one slice:** about 12 scenarios; split into slices 8 and 9.
- **Courses as their own screen and table:** see Decision 1.
- **A docs-only slice for the standing docs:** see Decision 19.
- **Usage counts before the ask slice:** nothing would be counted. Counting inside the ask slice would take it past 7 scenarios.

## Open findings

- **Intent §4, data store row, and `.github/workflows/database.yml`:** the intent approves enabling vector search through the existing database workflow but does not name the Validate job's Postgres image, which has no vector extension. Decision 15 changes it; the slice is not marked BLOCKED because the approved change cannot pass the pull request check without it. Audit in the pull request.
- **`.claude/repo-profile.md`** states that the site reads seven settings by name and describes the stand-ins. Intent §4 approves updating only `CLAUDE.md`, `Reference.md` and `OVERVIEW.md`, so slices 2 and 4 leave the profile as it is and its sentence becomes out of date (nine settings). The owner should update it or approve the edit.
- **Intent §8 "Answers stream" against §6 DoD 14 "no partial answer":** resolved in Decision 10 in favour of the definition of done; flagged because it changes what the owner might expect to see while waiting.
- **Intent §2.2 "about 10 seconds" with the Vercel function limit:** the real-key timing is a human-only manual check; the automated check only proves the stand-in path (under 3 seconds).
- **Study usage line wording (left open after the one fix pass):** `question-usage-counts` now builds a separate study line ("Study requests today (UTC)" and "Study requests this month (UTC)"). `quiz-and-flashcards-from-notes` (its scenario 6 and Assumption 14) still says a request "adds to today's and this month's usage", and `summaries-from-notes` Assumption 8 uses its own wording. The spec stage for those two slices must align them to the study line and these labels.
- **Does a "not covered" result count as usage?** `question-usage-counts` counts a question answered "not covered"; the quiz and summary stories count no "not covered" result. Decision 17 only excludes requests that fail before reaching Anthropic. The spec stage must settle it, since it depends on whether such a request reaches Anthropic.
- **Wording shared across the ask stories:** `ask-within-one-course`, `ask-about-blog-posts`, `question-usage-counts` and the study stories record the Ask area, the source list, the "not covered" message and the plain failure message as assumptions, because `ask-notes-with-sources` has no spec yet. The wording of `ask-about-blog-posts` and `ask-notes-with-sources` was not aligned. The spec stage must match them to `ask-notes-with-sources` once it is specified.
