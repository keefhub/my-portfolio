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
