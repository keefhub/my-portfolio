=====================================================================
Task 1 — The answer service module, its stand-in, and the new setting in the test run, the older tests and the docs
Completed: 2026-12-05      Commit: a3eb5d0

Summary: A server-only answer module (src/lib/server/answer.ts) turns a question and its source parts into a typed outcome (answered, not-set-up, unreachable, refused), reads the new ANTHROPIC_API_KEY setting in that one file only, and has a file-based stand-in for the test run. The setting is added to the test run config, the standing docs (nine settings), the README and the pull request template, and to the older specs' name lists.
Decisions: Real mode also returns unreachable, with no request, when the call's time limit is 0 or less. Stand-in mode runs inside one try/catch, so a filesystem error returns unreachable. The unset check comes first, then empty parts, then the marker reads, then the received.jsonl append. An answer item with a non-text type is skipped; a text item whose text is not a string makes the whole answer unreachable.
Deviations: None.
Files changed: src/lib/server/answer.ts (created), playwright.config.ts (modified), CLAUDE.md (modified), README.md (modified), .github/pull_request_template.md (modified), e2e/ask-notes-with-sources.spec.ts (created), twelve older e2e specs (name lists and sentences only)
E2E tests written: E2E-29, E2E-30      Passed before the change: public-site-reads-database-acceptance E2E-ACC-18, retire-repo-content E2E-01 and E2E-11, study-notes-by-course E2E-29, notes-searchable-by-meaning E2E-20 (guards; they cannot go red from a name list).
Manual checks pending: E2E-37 (real-provider check, later). The hosting acceptance SETTINGS edit is verified by reading only (E2E-ACC-21 is red at base).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high; large-diff, 193 non-test lines)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | the answer call follows redirects, and a custom key header could be forwarded on a cross-origin redirect; the spec lists the fetch options literally, so left (answer.ts:71)
Findings: nit | note | logged | stand-in mode does not reject a time limit of 0 or less as real mode does; the caller never calls under 1000 ms (answer.ts:134-149)
=====================================================================

=====================================================================
Task 2 — The question embedding, the retrieval read, the ask flow and the owner-only route
Completed: 2026-12-05      Commit: cba2261

Summary: The owner-only POST /api/admin/study-notes/ask/ route checks the owner first, validates the question, embeds it with the question-side instruction, reads the best matching note parts (only parts whose stored fingerprint matches the note's current text), keeps at most 5 notes and 16,000 characters of parts, asks the answer service under one 10-second deadline, and replies with the answer and the notes it used, or says the notes do not cover the question with no sources. A provider or database failure replies as unavailable with no partial answer.
Decisions: The stand-in read skips stored parts with malformed fields. An embedding result without exactly one vector, or an empty answer text, is treated as unavailable. A body that does not parse gives 400 without calling the service; a throw from the service gives 503. The retrieval statement is written on several lines with the same newline escape as the search-states statement; its text is unchanged.
Deviations: None.
Files changed: src/lib/admin/ask.ts (created), src/lib/server/askStore.ts (created), src/app/api/admin/study-notes/ask/route.ts (created), src/lib/server/embedding.ts (modified), src/lib/server/noteSearchSql.ts (modified), src/lib/server/database.ts (modified), e2e/ask-notes-with-sources.spec.ts (modified)
E2E tests written: E2E-03, E2E-08, E2E-09, E2E-10, E2E-11, E2E-12, E2E-13, E2E-14, E2E-15, E2E-17, E2E-22, E2E-23, E2E-24, E2E-27      Passed before the change: None.
Manual checks pending: E2E-37 (real-provider check, later).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: 1, answered: DOC-CLAUDE for the new route; the CLAUDE.md route row lands in Step 4 as the spec's Expected warning line says)
Tier: high (spec Risk: high; large-diff, 306 non-test lines)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | request.json() reads the whole body before the length check; only the owner gets that far (route.ts:25)
=====================================================================

=====================================================================
Task 3 — The Ask screen, the Knowledge base areas and opening a source in Notes
Completed: 2026-12-05      Commit: 2b5a39a

Summary: The Knowledge base section now has two areas, Notes and Ask. The Ask screen takes a question, shows a waiting state, then the answer with the notes it used (each opens that note in Notes), or says the notes do not cover it, or shows a plain message when the service is unavailable or not set up; no partial answer is ever shown, and nothing is stored in the browser. Opening a source whose note was deleted shows a plain message. The Notes screen behaves as before.
Decisions: The answer region holds only the question and answer paragraphs; the Sources heading and list follow it as siblings. The field error clears only on the next valid submit. NotesEditor opens the handed-in note once per mount through a ref-guarded effect, and KnowledgeBase remounts it with a new key on every source open and on every switch back to Notes. notesClient get gained an optional not-found factory that only get passes. The browser client treats a reply with an extra or missing key as a failure. The area buttons wrap on narrow screens.
Deviations: None.
Files changed: src/lib/admin/askClient.ts (created), src/app/components/admin/AskPanel.tsx (created), src/app/components/admin/KnowledgeBase.tsx (created), src/app/components/admin/AdminPanel.tsx (modified), src/app/components/admin/NotesEditor.tsx (modified), src/lib/admin/notesClient.ts (modified), e2e/ask-notes-with-sources.spec.ts (modified)
E2E tests written: E2E-01, E2E-02, E2E-04, E2E-05, E2E-06, E2E-07, E2E-16, E2E-18, E2E-19, E2E-20, E2E-21, E2E-25, E2E-26, E2E-28, E2E-31, E2E-32, E2E-33, E2E-34, E2E-35      Passed before the change: None.
Manual checks pending: E2E-37 (real search provider and the answer model id, the owner's SIT check).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: 2, answered: DOC-DESIGN for AskPanel and KnowledgeBase; Reference.md names them in Step 4 as the spec's Expected warning line says)
Tier: high (spec Risk: high; large-diff, 309 non-test lines)
Review: risk reviewer PASS (review 1)
Findings: nit | note | logged | the waiting status paragraph is removed when the answer arrives and the Answer region is not live, so a screen reader may not announce it (AskPanel.tsx:73-100)
Findings: edge-case | note | logged | an answered reply with an empty sources list is accepted by the browser client; the server contract is the guard (askClient.ts:44-50)
Findings: edge-case | note | logged | a question with a NUL character is silently ignored with no message, as the spec says (AskPanel.tsx:40-44)
=====================================================================

=====================================================================
Task 4 — Describe the route, the files and what leaves the site in the standing docs
Completed: 2026-12-05      Commit: 9a35b45

Summary: CLAUDE.md has the row for the owner-only ask route and a sentence that questions and answers are never stored; Reference.md describes the answer service, the ask flow, the Knowledge base areas and the new setting; OVERVIEW.md item 14 records the owner's approval of the answer service and the ninth setting, and item 13 stays as the historical ruling.
Decisions: Reference.md shows KnowledgeBase as the parent of the NotesEditor node. No OVERVIEW.md index row was added beyond what the packet asked.
Deviations: None.
Files changed: CLAUDE.md (modified), Reference.md (modified), docs/features/OVERVIEW.md (modified), e2e/ask-notes-with-sources.spec.ts (modified)
E2E tests written: E2E-36      Passed before the change: None.
Manual checks pending: E2E-37 (the owner's SIT check with real keys; never run).

Attempts: 1
Auto-revisions: 1 (spec 0.2.1: the Step's wording named the manual row E2E-37 in a test-file line, so the gate demanded a test for it; reworded, no row or decision changed; the docs work was kept as it was)
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (tier low)
Findings: none
=====================================================================

=====================================================================
Completion — ask-notes-with-sources
Completed: 2026-12-05

Built: the owner can open Knowledge base then Ask, type a question, and get an answer written from their own notes (Claude Haiku via a server-only module with a file-based stand-in) with the notes it used listed and each opening in Notes; a question the notes do not cover gets "Your notes do not cover this question." with no sources; a provider or database failure or a missing key gives a plain message and no partial answer. The route is owner-only, checks the owner before reading the body, uses only notes whose stored fingerprint matches their current text, never stores or logs a question or answer, and keeps the key in one server file. A ninth setting, ANTHROPIC_API_KEY, is named in the test run config and the standing docs (never valued).
Deviations from the spec: None in the build. One wording-only spec revision (0.2.1) after Task 4's gate counted the manual row E2E-37 as a test to write.
[auto] decisions: 21 in spec.md (D-02, D-04 split, D-09, D-19 among the revised ones); the revision added none.
Feature review: PASS (review 1)
Findings: edge-case | note | logged | the 12-piece and 16,000-character caps and the 40-match limit of D-08 have no test of their own; only the 5-note cap and multi-piece inclusion do (askStore.ts:27-41)
Findings: edge-case | note | logged | the real hybrid read (NOTE_MATCHES_SQL) is never run by the test run; the owner's SIT check is the only real test of it (noteSearchSql.ts:15-27)
Findings: edge-case | note | logged | the model id, the version header and the effort setting are used literally and are unverified; a wrong value fails safe with the plain message (answer.ts:11,19,40)
Final verification: npm run build ok; e2e/ask-notes-with-sources.spec.ts 36 passed, 0 failed, 0 flaky, 0 skipped (of 36); the older Verify commands passed in each task.
Manual checks still pending: E2E-37 (SIT, real keys: a question the note answers names 10 ms and lists the note; an uncovered question says so with no sources). Never run.
Follow-ups not in scope: a test for the piece and character caps; the owner's SIT check of the real search read and the answer service format.
=====================================================================

