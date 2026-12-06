=====================================================================
Task 1 — The optional course in the ask flow, the read and the route
Completed: 2026-12-05      Commit: 24f3b7d

Summary: The ask route accepts an optional course (absent, null, or one non-blank string of at most 100 characters; anything else is refused before any outside call). A course question reads the notes list first and matches the course the way the notes list does; a course with no notes answers "course-empty" before any search or answer call; a failed list read is unavailable, never "no notes". The search statement gained one condition that limits the parts to the course's notes before ranking and the limit, and the stand-in read filters the same way, so a one-course question never sends another course's text.
Decisions: NOTE_MATCHES_SQL and its comment were moved above NOTE_SEARCH_STATES_SQL so the added condition is the first occurrence E2E-12 reads; no statement text changed apart from the one added line and the comment. The stand-in filter uses a Set of the course's note ids and an empty list matches nothing. checkCourse runs after checkQuestion and before the try; the notes read is inside the try.
Deviations: The statement order change above is the only structural difference from the Step's file layout.
Files changed: src/lib/admin/ask.ts (modified), src/lib/server/noteSearchSql.ts (modified), src/lib/server/database.ts (modified), src/lib/server/askStore.ts (modified), src/app/api/admin/study-notes/ask/route.ts (modified), e2e/ask-within-one-course.spec.ts (created)
E2E tests written: E2E-01 to E2E-12      Passed before the change: E2E-03, E2E-06 (regression guards for behaviour that must stay unchanged).
Manual checks pending: None for this Task (E2E-28 is the Step 3 manual row).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high)
Review: risk reviewer PASS (review 1)
Findings: none
=====================================================================

=====================================================================
Task 2 — The browser store and the Ask screen with the course choice
Completed: 2026-12-06      Commit: 1613477

Summary: The Ask screen has a "Course" choice (All courses, then each course as a native radio, long names wrap), read once when the screen opens; a question goes out with the chosen course, the answer shows an "Asked about" line, a course with no notes shows a plain status message and keeps the question and choice, and a failed list read shows "The notes could not be loaded." and disables Ask. The browser store sends the course only when one is chosen and accepts the new "course-empty" reply with the same strict reader. Nothing about the choice is stored.
Decisions: The selection is held as the radio value (the group key) and the label is looked up from the loaded groups at submit; while the list loads, or if the key is not found, the question goes out with no course. The list read uses its own effect with an active flag, setting state only inside then/catch. The fieldset is disabled while an answer is written.
Deviations: None in the build. The spec's Verify line for the whole new spec says 26 passed; the file runs 28 tests because E2E-17 and E2E-25 are outlines that run twice (light and dark; with and without notes). The gate does not compare counts; recorded here.
Files changed: src/lib/admin/askClient.ts (modified), src/app/components/admin/AskPanel.tsx (modified), e2e/ask-within-one-course.spec.ts (modified)
E2E tests written: E2E-13 to E2E-26      Passed before the change: None.
Manual checks pending: None for this Task.

Attempts: 1 (the implementer reported BLOCKED on a defect in the locked test E2E-20: unroute was called with a different function reference so the 503 route was never removed; the test author corrected the test only, the staged test was re-staged and the implementation was not changed)
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (spec Risk: high)
Review: risk reviewer PASS (review 1)
Findings: edge-case | note | logged | the mount-time list read can race the older E2E-34 of the ask spec if the list request is still in flight when the test goes offline; the older spec passed 36 of 36 in the implementer's run (AskPanel.tsx:45-61)
Findings: edge-case | note | logged | submit() does not itself check a failed list read; only the disabled button blocks it, and a textarea cannot submit on Enter (AskPanel.tsx:70-78)
=====================================================================

=====================================================================
Task 3 — Describe the optional course in the standing docs
Completed: 2026-12-06      Commit: db0075c

Summary: CLAUDE.md's ask route row now says an optional course limits the question to that course's notes (matched as the notes list matches courses) and that a course with no notes is answered course-empty before anything is sent. Reference.md describes the course field, the course-empty reply and the Ask screen's Course choice and Asked about line.
Decisions: Reference.md's AskPanel entry continues after "nothing is stored" on two indented lines inside the code fence; the route paragraph gained the course sentences after its last sentence.
Deviations: None. The spec's Verify counts for the whole new spec file (26 for Steps 1 and 2, 27 for Step 3) are lower than the 28 and 29 tests the file runs, because E2E-17 and E2E-25 are outlines that run twice; the gate does not compare counts.
Files changed: CLAUDE.md (modified), Reference.md (modified), e2e/ask-within-one-course.spec.ts (modified)
E2E tests written: E2E-27      Passed before the change: None.
Manual checks pending: E2E-28 (SIT, real keys: a one-course question answers from that course only; never run).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (tier low)
Findings: none
=====================================================================

=====================================================================
Completion — ask-within-one-course
Completed: 2026-12-06

Built: the owner can limit a question to one course or ask about everything. The Ask screen has a "Course" choice (All courses plus each course, read once when the screen opens); a one-course question uses only that course's notes (the course is matched the way the notes list matches courses, and the retrieval reads only that course's parts before ranking, so another course's text is never sent), the answer shows an "Asked about" line, a course with no notes answers plainly before anything is sent, and a failed course-list read shows a plain message and disables Ask. The choice is not stored. The standing docs describe the optional course.
Deviations from the spec: None in the build. One test (E2E-20) was corrected once by the test author because it removed its 503 route with a different function reference; the spec's Verify pass counts (26 and 27) are lower than the 28 and 29 tests the file runs because two rows are outlines that run twice.
[auto] decisions: 19 in spec.md (18 [auto] and 2 [human: intent §N] in Section 2.7); no auto-revision was needed.
Feature review: PASS (review 1)
Findings: edge-case | note | logged | submit() does not itself check a failed course-list read; only the disabled Ask button enforces BR-14b and a textarea cannot submit on Enter (AskPanel.tsx:70)
Findings: edge-case | note | logged | the mount-time course-list read could race the older ask spec's offline test; it passed (36 of 36 in Task 2, the Completion run 29 of 29) (AskPanel.tsx:45)
Final verification: npm run build ok; e2e/ask-within-one-course.spec.ts 29 passed, 0 failed, 0 flaky, 0 skipped (of 29); the older Verify commands passed in each task.
Manual checks still pending: E2E-28 (SIT, real keys: a one-course question answers from that course only; the real retrieval statement with the course condition is only proved on a local PostgreSQL 16 with pgvector, OQ-1). Never run.
Follow-ups not in scope: an early return in submit() when the list read failed.
=====================================================================

