=====================================================================
Task 1 — The ask route answers from a list of picked courses
Completed: 2026-12-06      Commit: 3940f90

Summary: The ask service reads a list of picked courses (checkCourses in ask.ts), narrows the search to those courses' notes with no posts, answers course-empty before any outside call, and still reads the earlier single course key.
Decisions: checkCourses reuses checkCourse per item and dedupes with courseKey; a body with both course and courses non-null is invalid; courses wins when non-empty, else a single course is a list of one; an empty list means none picked.
Deviations: None.
Files changed: src/lib/admin/ask.ts (modified), src/lib/server/askStore.ts (modified), e2e/ask-several-courses.spec.ts (created)
E2E tests written: E2E-01..E2E-08      Passed before the change: E2E-03, E2E-07
Manual checks pending: None.

Attempts: 1
Auto-revisions: None. A test defect (freshState did not clear the stand-in usage file, so E2E-08 failed when run with E2E-01..07) was found by the implementer and fixed by a fresh test author before the tests were re-locked; no assertion changed. The test author also noted that E2E-03's row says 3 search requests while the first no-course ask also sets a post up (4 in total); the test counts the 3 question requests.
Mechanical gate: PASS (warnings: none)
Tier: high (Risk: high; test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: None.
=====================================================================
