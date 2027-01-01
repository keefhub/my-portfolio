=====================================================================
Task 1 — The ask route takes earlier turns and streams its answer
Completed: 2026-12-06      Commit: 0fe8408

Summary: ask.ts gains checkTurns (cap 10, answer at most 10000 code points); answer.ts streams from the answer service with one event reader shared by the real reply and the stand-in; askStore.ts builds the search text from the last 3 earlier questions plus the follow-up, sends turns as message pairs, holds back the not-covered sentinel, and counts once; the route answers stream: true with NDJSON and keeps the JSON mode unchanged.
Decisions: One event-text reader (readEventStream) for real and stand-in replies; an event with no data lines is skipped; the stand-in streams through standInStream and leaves standInReply untouched; messageBody takes optional turns (default empty) so study and summary requests are unchanged; shared steps in answerQuestion(input, deadline, answerer) with one counted() helper holding the single await recordUse(; hold-back is a holdBack(onText) wrapper; the route runs service.stream from ReadableStream.start without awaiting and catches every write and close; JSON mode validates with readAskInput and service.ask validates again.
Deviations: None. The implementer ran on Opus (owner's instruction for challenging tasks).
Files changed: src/lib/admin/ask.ts (modified), src/lib/server/answer.ts (modified), src/lib/server/askStore.ts (modified), src/app/api/admin/study-notes/ask/route.ts (modified), e2e/ask-follow-ups-in-a-chat.spec.ts (created)
E2E tests written: E2E-01..E2E-08      Passed before the change: E2E-06
Manual checks pending: None.

Attempts: 1
Auto-revisions: None. The checkout was shallow, so knowledge-base-acceptance E2E-ACC-26..28 failed on a missing history commit; after git fetch --unshallow they pass (3 passed).
Mechanical gate: PASS (warnings: none)
Tier: high (Risk: high; large-diff; test-passed-before-change)
Review: risk reviewer PASS (review 1, Opus; proved the turn cap guard by removing it in a scratch copy)
Findings: cost | note | logged | route.ts:33 the stream has no cancel handler, so if the browser leaves the answer request still runs and a finished turn is counted
Findings: nit | note | logged | route.ts:71 JSON mode validates the body twice; harmless
=====================================================================
=====================================================================
Task 2 — The Ask area holds a chat that types out its answers, with New chat
Completed: 2026-12-06      Commit: 86986b7

Summary: askClient reads the NDJSON stream (15 s total limit) and sends the newest 10 turns; AskPanel keeps a chat thread (ol "Chat"), a "Reply being written" region while text streams, New chat, and per-turn course lines and sources. Six earlier Ask specs were rewritten by rules R1-R11.
Decisions: Body {question, courses?, turns? (newest ASK_TURN_CAP), stream:true}; the done line is checked with the strict readAnswer once type is removed; blank lines between records are skipped; a second final line, an error line, a malformed line or no final line throws requestFailure(); the writing turn's li appears when Ask is pressed and its region with the first text; the waiting status clears on the first text; scrollIntoView({block:"nearest"}) on a change in turn count or writing state.
Deviations: e2e/ask-notes-with-sources.spec.ts E2E-01 keeps its old title ("...and the question stays") although Decision 23 retitles it and its assertions now expect the box emptied: the gate requires a retitled id to be named in the Step, and the spec lint then counts it as a second writer of this feature's own E2E-01 (same id), so no wording satisfies both scripts. Follow-up: retitle that test, or teach the two scripts about earlier-file ids. Implementer and test author ran on Opus (owner's instruction for challenging tasks).
Files changed: src/app/components/admin/AskPanel.tsx (modified), src/lib/admin/askClient.ts (modified), e2e/ask-follow-ups-in-a-chat.spec.ts (modified), e2e/ask-notes-with-sources.spec.ts (modified), e2e/ask-several-courses.spec.ts (modified), e2e/ask-within-one-course.spec.ts (modified), e2e/ask-about-blog-posts.spec.ts (modified), e2e/question-usage-counts.spec.ts (modified), e2e/knowledge-base-acceptance.spec.ts (modified)
E2E tests written: E2E-09..E2E-22      Passed before the change: None.
Manual checks pending: E2E-23

Attempts: 1
Auto-revisions: (1) Decision 24 / R10: knowledge-base-acceptance E2E-ACC-14's "reply stopped part way" cause expects the unfinished message, since streamed text appears first. (2) Decision 25 / R11: question-usage-counts E2E-01 waits for the emptied box, not for Ask enabled, after each finished answer. A third, clerical attempt to name the retitled E2E-01 for the gate was not applied (see Deviations). The implementation was kept in the tree across revisions.
Mechanical gate: PASS (warnings: none)
Tier: high (Risk: high; large-diff)
Review: risk reviewer PASS (review 1, Opus; proved the client turn cap by mutation)
Findings: vacuous-test | note | logged | e2e/ask-follow-ups-in-a-chat.spec.ts:572 askAndWait counts the writing li too, so it can pass before a turn finishes; the following count assertion still catches it
Findings: conformance | note | logged | ask-notes-with-sources E2E-19 now pins the reply with a marker, so the answer text no longer shows the Triangles note was quoted; Sources still require it
=====================================================================
=====================================================================
Task 3 — The standing docs say what a follow-up sends
Completed: 2026-12-06      Commit: 26793b5

Summary: CLAUDE.md (ask route row and content storage), Reference.md and OVERVIEW §2 items 12 and 14 now say that a follow-up sends the 10 most recent earlier turns of the same chat and that the answer streams; E2E-24 pins the wording.
Decisions: Doc edits are additions; no retired phrase remains in CLAUDE.md.
Deviations: None (the Step lists the spec file as changed; the test author's E2E-24 was already there and the implementer left the file alone).
Files changed: CLAUDE.md (modified), Reference.md (modified), docs/features/OVERVIEW.md (modified), e2e/ask-follow-ups-in-a-chat.spec.ts (modified)
E2E tests written: E2E-24      Passed before the change: None.
Manual checks pending: E2E-25

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (low tier)
Findings: None.
=====================================================================
=====================================================================
Completion
Completed: 2026-12-06

Built: the Ask area is a chat. Questions and answers stack up in a thread; a follow-up sends the chat's 10 most recent earlier turns to the answer service (search uses the last 3 earlier questions plus the follow-up); the answer streams word by word with sources at the end; New chat starts afresh and keeps the picked courses; a failure after text appeared shows "The answer could not be finished. Your notes are saved." and nothing partial stays. The chat lives in the open page only (saving is the next slice).
Deviations from the spec: ask-notes-with-sources E2E-01 keeps its old title (gate and spec-lint id collision); its assertions follow the spec.
[auto] decisions in the spec: 19 (added by auto-revision: Decision 24, R10 for E2E-ACC-14; Decision 25, R11 for question-usage-counts E2E-01).
Feature review: PASS
Findings: rule | note | logged | route.ts:33 no cancel handler on the stream: a dropped connection still finishes the answer and counts it
Findings: conformance | note | logged | ask-notes-with-sources.spec.ts:815 old title kept, see Deviations
Findings: doc | note | logged | CLAUDE.md:74 says the search gets "the earlier questions"; it is the last 3 (Reference.md:355 says so)
Findings: vacuous-test | note | logged | ask-follow-ups-in-a-chat.spec.ts:575 askAndWait can count the writing li; later waits still catch an unfinished turn
Final verification: npm run build ok; npx playwright test e2e/ask-follow-ups-in-a-chat.spec.ts 23 passed, 0 failed. During Task 2, run per file: ask-notes-with-sources 36, ask-several-courses 21, ask-within-one-course 29, ask-about-blog-posts 26, question-usage-counts 23, knowledge-base-acceptance 29, all passed.
Manual checks pending: E2E-23, E2E-25 (real-key checks of the streamed reply; never run).
Follow-ups: the stream cancel handler; the E2E-01 retitle once the gate scripts handle earlier-file ids.
=====================================================================
