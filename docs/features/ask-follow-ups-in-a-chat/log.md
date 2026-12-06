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
