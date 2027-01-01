# Ask as a saved chat, with several courses: intent acceptance

- **Intent:** `docs/requirements/ask-chat-and-courses-intent.md`

Lines are numbered in order within §5 (hard constraints) and §6 (definition of done) of the intent. The §7 items are numbered §7.1 to §7.3.

## Coverage

| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | Filter the course list by typing, pick two courses, ask; the answer and every listed source come from those two courses | E2E-ACC-01 | automated |
| §6.2 | With courses picked, a question only a post or an unpicked course can answer gets the not-covered reply | E2E-ACC-02 | automated |
| §6.3 | With no course picked, a question is still answered from a note or a blog post | E2E-ACC-03 | automated |
| §6.4 | A follow-up that does not restate the topic is answered below the first turn in the same chat | E2E-ACC-04 | automated |
| §6.5 | The answer is typed out in pieces while written, and sources appear only when it finishes | E2E-ACC-05 | automated |
| §6.6 | New chat starts empty and its first question carries no earlier turns | E2E-ACC-06 | automated |
| §6.7 | After reopening the panel, past chats are listed, open with every turn and sources, and can be continued | E2E-ACC-07 | automated |
| §6.8 | A chat is deleted after confirming; it leaves the list and cannot be opened | E2E-ACC-08 | automated |
| §6.9 | A failure partway shows the plain message, saves no partial answer, leaves earlier turns, and the question can be asked again | E2E-ACC-09 | automated |
| §6.10 | Each answered question, follow-ups included, adds one to the day's count; a failed one adds none | E2E-ACC-10 | automated |
| §6.11 | Signed out or another account: the panel shows no chat text and every chat request is refused | E2E-ACC-11 | automated |
| §6.12 | Study area keeps one course choice and stores nothing; public site, blog, feeds and sitemap still load | E2E-ACC-12 | automated |
| §5.1 | Signed-out and other-account calls to every chat and ask route are refused before anything is read, stored, counted or sent | E2E-ACC-13 | automated (negative) |
| §5.2 | No saved question, answer or title is on any public page, address, feed or sitemap | E2E-ACC-14 | automated (negative) |
| §5.3 | A finished question and answer are saved in full and in order and reopen exactly as seen, with sources | E2E-ACC-15 | automated |
| §5.4 | A cut-off, truncated or failed answer is never saved or counted as finished, and can be asked again | E2E-ACC-16 | automated (negative) |
| §5.5 | With courses picked, only those courses' notes and no post are used; every listed source is in a picked course | E2E-ACC-17 | automated (negative) |
| §5.6 | After a confirmed delete the chat is not listed and cannot be opened, continued or added to | E2E-ACC-18 | automated (negative) |
| §5.7 | A follow-up sends at most the newest 10 earlier turns of its own chat and nothing from another chat | E2E-ACC-19 | automated (negative) |
| §5.8 | Only note and post text, questions and the same chat's earlier turns leave the site; no other content or email | E2E-ACC-20 | automated (negative) |
| §5.9 | Quiz, flashcard and summary results are never stored and the usage count holds no wording | E2E-ACC-21 | automated (negative) |
| §5.10 | No package added, no new outside address or setting, no secret in the repo, browser, page or reply | E2E-ACC-22 | automated (negative) |
| §5.11 | Public files are unchanged by the goal and load no chat or knowledge base code or data | E2E-ACC-23 | automated (negative) |
| §5.12 | Course list, chat, past chats and delete confirm fit 375 px with no sideways scroll, readable in light and dark, tokens only | E2E-ACC-24 | automated |
| §7.1 | Merge the pull request into `develop` | — | manual: a human action outside the app |
| §7.2 | Three-turn chat with real keys about real notes: follow-ups understood, answers correct and cited, typed word by word | — | manual: needs the real Anthropic and DeepInfra services; the tests use stand-ins and cannot judge answer quality |
| §7.3 | Judge whether the turn cap (10) feels right in real use | — | manual: a judgement of the owner |

## Test fixes
None.

## Open findings
None.
