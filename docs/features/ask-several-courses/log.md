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
=====================================================================
Task 2 — The Ask screen picks several courses from a searchable list
Completed: 2026-12-06      Commit: a4729cb

Summary: AskPanel replaces the one-course radio group with a "Courses" fieldset: a "Filter courses" box, a "Picked courses" list with Remove and Clear, and checkboxes. askClient sends the picked labels as courses; ask.ts gains the plural course-empty message and the list form of the Asked about line. The four earlier Ask specs were rewritten for the new control.
Decisions: The picked-courses list holds only the rows and Clear sits in a div after it (E2E-10, -11 and -13 count list items); Remove and Clear act on picked keys, and labels are looked up from the groups at render and ask time; picked keys that no longer match a group are dropped when sending.
Deviations: None in code. The test author also made the reset helpers of ask-within-one-course.spec.ts and ask-about-blog-posts.spec.ts clear the stand-in usage file (test hygiene, outside the Step text; noted by the risk reviewer).
Files changed: src/app/components/admin/AskPanel.tsx (modified), src/lib/admin/ask.ts (modified), src/lib/admin/askClient.ts (modified), e2e/ask-several-courses.spec.ts (modified), e2e/ask-within-one-course.spec.ts (modified), e2e/knowledge-base-acceptance.spec.ts (modified), e2e/ask-about-blog-posts.spec.ts (modified), e2e/question-usage-counts.spec.ts (modified)
E2E tests written: E2E-09..E2E-19      Passed before the change: None.
Manual checks pending: None.

Attempts: 1
Auto-revisions: (1) E2E-11 expected exactly one source for an all-courses question, but the seeded Chemistry note also legitimately matches; Decision 16 asserts the post is among the sources and the request carries no courses key. (2) The gate failed two reworded titles of ask-within-one-course.spec.ts (its E2E-22, E2E-23) that the Step did not name by id; Decision 17 names them in Step 2. Both revisions kept the working implementation in the tree.
Mechanical gate: PASS (warnings: none)
Tier: high (large-diff, implementer-deviation)
Review: risk reviewer PASS (review 1)
Findings: hygiene | note | logged | ask-about-blog-posts.spec.ts dbReset() also clears the usage file, outside the Step text
=====================================================================
=====================================================================
Task 3 — Standing docs follow the new control
Completed: 2026-12-06      Commit: 5a51bb8

Summary: CLAUDE.md's ask route row and Reference.md's AskPanel line and ask data flow describe the several-course choice; E2E-20 (code shape) and E2E-21 (docs) were added.
Decisions: CLAUDE.md says optional courses (any number) limit the question and no blog post is read when a course is picked; Reference.md describes the picker and the Asked about line.
Deviations: None.
Files changed: CLAUDE.md (modified), Reference.md (modified), e2e/ask-several-courses.spec.ts (modified)
E2E tests written: E2E-20, E2E-21      Passed before the change: E2E-20
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: high (Risk: test-passed-before-change)
Review: risk reviewer PASS (review 1)
Findings: wording | note | logged | Reference.md:355 repeats "a question that names a course reads no post" (singular) after the new plural clause
=====================================================================
=====================================================================
Completion
Completed: 2026-12-06

Built: the Ask area takes any number of courses from a searchable list (filter box, picked list with Remove and Clear, checkboxes). With courses picked, only those courses' notes are searched and no blog post; with none picked, every note and post is searched as before. The ask route reads a courses list and still accepts the earlier single course. Standing docs updated.
Deviations from the spec: None in behaviour. Test hygiene outside the Step text: two earlier specs' reset helpers also clear the stand-in usage file.
[auto] decisions in the spec: 16 (two added by auto-revision: Decision 16, E2E-11 asserts the post is among the sources; Decision 17, Step 2 names the two retitled earlier tests).
Feature review: PASS
Findings: doc | note | logged | Reference.md:355 keeps a singular "names a course" clause after the plural one
Findings: edge-case | note | logged | AskPanel.tsx:111 drops picked keys with no matching group; unreachable today since groups load once, would matter if groups were refreshed
Final verification: npm run build ok; npx playwright test e2e/ask-several-courses.spec.ts 21 passed, 0 failed. Earlier Ask specs run per file during Tasks 2-3: ask-within-one-course 29, ask-about-blog-posts 26, question-usage-counts 23, knowledge-base-acceptance E2E-ACC-05 1, all passed.
Manual checks pending: None.
Follow-ups: None in scope.
=====================================================================
