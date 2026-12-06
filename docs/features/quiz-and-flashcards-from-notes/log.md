=====================================================================
Task 1 — The study rules, the generation function, the study flow and the owner-only route
Completed: 2026-12-06      Commit: f960716

Summary: an owner-only POST route /api/admin/study-notes/study/ takes {kind, course?, topic?}, checks the owner first, and writes a quiz or flashcard set only from the owner's notes (never posts): a topic request searches the notes and sends only the matching pieces, a course-only request reads the course's newest searchable notes; no notes or no match is answered "not covered" with no service call. The reply is read strictly (the first 10 items kept, every item validated, sources mapped from passage numbers to the notes) and any failure is a plain unavailable or not-set-up reply. One study request is counted through recordUse("study") only when the answer service's reply was read; a refused, blank, search-decided not-covered or failed request adds nothing.
Decisions: studyFromParts shares the mode, requestAnswer, readAnswer, appendReceived and readMarker helpers while answerFromParts and standInAnswer stay unchanged; generate returns {outcome, counted} and the service counts once; the course-only path reads at most 5 searchable notes in list order.
Deviations: None.
Files changed: src/lib/admin/study.ts (added), src/lib/server/answer.ts (modified), src/lib/server/studyStore.ts (added), src/app/api/admin/study-notes/study/route.ts (added), e2e/quiz-and-flashcards-from-notes.spec.ts (added)
E2E tests written: E2E-02, E2E-07, E2E-09, E2E-11, E2E-12, E2E-13, E2E-16, E2E-17, E2E-20, E2E-23      Passed before the change: None.
Manual checks pending: None in this task.
Warning cleared: DOC-CLAUDE (new route with no CLAUDE.md change) is deferred to Step 3, which adds the Routes row and paragraph (E2E-22).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: 1, DOC-CLAUDE, answered above)
Tier: high
Review: PASS (review 1)
Findings: doc | note | logged | the DOC-CLAUDE warning is expected and answered above
=====================================================================
=====================================================================
Task 2 — The browser store, the Study screen and the third area
Completed: 2026-12-06      Commit: ae8a7a9

Summary: the Knowledge base section has a third button, Study, behind the same leave guard as Ask. The Study screen lets the owner pick Quiz or Flashcards, a course (All courses by default) and an optional topic, then Generate; it shows each item's question with a Show answer button and the source note, which opens that note. A failed or unreadable request shows only a plain message and keeps the choices; a readable reply refreshes the usage line. studyClient.ts sends one request with a 12 s limit and reads the reply strictly.
Decisions: Generate and the Topic label use font inherit so they meet the 14 px floor; each item is its own component with its own open state; AbortSignal.timeout(12000) is written inline because E2E-21 greps that text; Generate reads "Generating" while busy and the choices are disabled during a request.
Deviations: None.
Files changed: src/lib/admin/studyClient.ts (added), src/app/components/admin/StudyPanel.tsx (added), src/app/components/admin/KnowledgeBase.tsx (modified), e2e/quiz-and-flashcards-from-notes.spec.ts (modified)
E2E tests written: E2E-01, E2E-03, E2E-04, E2E-05, E2E-06, E2E-08, E2E-10, E2E-14, E2E-15, E2E-18, E2E-19, E2E-21      Passed before the change: None.
Manual checks pending: None in this task.
Warning cleared: DOC-DESIGN (StudyPanel not named in Reference.md) is answered by Step 3, which describes it (E2E-22).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: 1, DOC-DESIGN, answered above)
Tier: high
Review: PASS (review 1)
Findings: nit | note | logged | the double click in E2E-14 would still send one request without the busyRef guard, because the button is already disabled; the row only requires one request
=====================================================================
=====================================================================
Task 3 — Describe the Study area in the standing docs
Completed: 2026-12-06      Commit: bbab11e

Summary: CLAUDE.md has a Routes row for /api/admin/study-notes/study/ and one added Content storage sentence (a study request sends only the course's note text or the matching pieces and the topic, never posts; the set is shown, never stored; one study request is counted when the answer service's reply was read); Reference.md describes the Study screen, the route and the usage refresh, and the KnowledgeBase entry now says three buttons. OVERVIEW.md and .claude/repo-profile.md were left untouched on purpose (D-23).
Decisions: the StudyPanel Component Tree entry is one long line with the tree glyph; the paragraph sits after the usage-counts paragraph.
Deviations: None.
Files changed: CLAUDE.md (modified), Reference.md (modified), e2e/quiz-and-flashcards-from-notes.spec.ts (modified)
E2E tests written: E2E-22      Passed before the change: None.
Manual checks pending: E2E-24 (SIT, real keys: generate a quiz and a flashcard set from a real note; also proves the real study reply format; never run).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (tier low)
Findings: none
=====================================================================

=====================================================================
Completion — quiz-and-flashcards-from-notes
Completed: 2026-12-06

Built: the Knowledge base section has a third area, Study. The owner picks Quiz or Flashcards, a course (All courses by default) and an optional topic, and gets up to 10 items written only from their own notes (never posts), each with a Show answer button and the source note, which opens that note. A topic request searches the notes and sends only the matching pieces and the topic; a course-only request uses the course's newest searchable notes; no notes or no match says "Your notes do not cover this." with no service call. The reply is read strictly and any failure shows a plain message and keeps the choices. One study request is counted in the study usage figures when the answer service's reply was read; refused, blank, search-decided not-covered and failed requests add nothing, and the question figures never move. Nothing is stored. The standing docs describe it.
Deviations from the spec: None.
[auto] decisions: 24 in spec.md (D-01 to D-24; D-01 to D-05 are [human: intent §N]); no auto-revision was needed (one review round, spec 0.1.1).
Feature review: PASS (review 1)
Findings: nit | note | logged | the 10-item cap is defined three times (studyStore.ts, answer.ts, studyClient.ts); a shared constant in study.ts would keep them in step
Findings: nit | note | logged | busyRef in StudyPanel is redundant with the disabled button, so E2E-14 would pass without it
Findings: nit | note | logged | onGenerated also refreshes the usage line for a search-decided not-covered result that is not counted (harmless re-read, D-19)
Final verification: npm run build ok; e2e/quiz-and-flashcards-from-notes.spec.ts 23 passed, 0 failed, 0 flaky, 0 skipped (of 23); the older Verify commands passed in each task.
Manual checks still pending: E2E-24 (SIT, real keys: generate a quiz and a flashcard set from a real note; also proves the real study reply format, OQ-1, and the 8 s answer cap, OQ-2). Never run.
Follow-ups not in scope: the host function-limit risk (OQ-3); summaries-from-notes reuses the route and generation function (OQ-7).
=====================================================================
