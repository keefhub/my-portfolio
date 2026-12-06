=====================================================================
Task 1 — The summary messages, the generation function, the summary flow and the owner-only route
Completed: 2026-12-06      Commit: 1b45ac7

Summary: an owner-only POST route /api/admin/study-notes/summary/ takes {course?, topic?}, checks the owner first, and writes a summary only from the owner's notes (never posts), listing the notes it used: a topic request searches the notes and sends only the matching pieces, a course-only request uses the course's newest searchable notes; no notes or no match answers "Your notes do not cover this." with no service call. The reply is read strictly (a summary and its cited passage numbers, sources mapped to notes and listed once in order of first citation; an empty or malformed citation list is a plain failure). One study request is counted through recordUse("study") only when the answer service's reply was read; refused, blank, search-decided not-covered and failed requests add nothing, and the question figures never move.
Decisions: summaryStore.ts is a private copy of studyStore's flow (passage budget, fence reading, deadline handling), as D-09 says; counting sits in createSummaryService.summarise after write returns a counted flag, so recordUse appears once; the route has the same structure as the study route.
Deviations: None.
Files changed: src/lib/admin/summary.ts (added), src/lib/server/answer.ts (modified), src/lib/server/summaryStore.ts (added), src/app/api/admin/study-notes/summary/route.ts (added), e2e/summaries-from-notes.spec.ts (added)
E2E tests written: E2E-01 to E2E-13      Passed before the change: None.
Manual checks pending: None in this task.
Warning cleared: DOC-CLAUDE (new route with no CLAUDE.md change) is deferred to Step 3, which adds the Routes row and paragraph (E2E-23).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: 1, DOC-CLAUDE, answered above)
Tier: high
Review: PASS (review 1)
Findings: none
=====================================================================
=====================================================================
Task 2 — The browser store, the summary view and the Summarise button
Completed: 2026-12-06      Commit: 83d4055

Summary: the Study area has a second section, "Summarise from your notes", with one Summarise button that uses the Course and Topic chosen above; it shows the summary as plain text with the notes it used, each source opening that note, "Your notes do not cover this." when the notes do not cover it, and a plain message on failure; a readable reply refreshes the usage line. The quiz section above it is unchanged (one button, Generate). summaryClient.ts sends one request with a 12 s limit and reads the reply strictly.
Decisions: StudyPanel replaces busy with a running state (none, quiz or summary) with busy derived from it, so Generate reads Generating only while a quiz request runs; a separate summaryShown state sits beside shown and each valid press clears the other; readInput does the shared checks for both buttons with Generate's texts and request unchanged; SummaryView lists sources keyed by source id.
Deviations: None.
Files changed: src/lib/admin/summaryClient.ts (added), src/app/components/admin/SummaryView.tsx (added), src/app/components/admin/StudyPanel.tsx (modified), e2e/summaries-from-notes.spec.ts (modified)
E2E tests written: E2E-14 to E2E-22      Passed before the change: None.
Manual checks pending: None in this task.
Warning cleared: DOC-DESIGN (SummaryView not named in Reference.md) is covered by Step 3 (E2E-23).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: 1, DOC-DESIGN, answered above)
Tier: high (diff size only)
Review: PASS (review 1)
Findings: doc | note | logged | the DOC-DESIGN warning is expected and answered above
=====================================================================
=====================================================================
Task 3 — Describe the summary in the standing docs
Completed: 2026-12-06      Commit: 65fac59

Summary: CLAUDE.md has a Routes row for /api/admin/study-notes/summary/ and one added Content storage sentence (a summary request sends only the course's note text or the matching pieces and the topic, never posts; the summary is shown, never stored; one study request is counted when the answer service's reply was read); Reference.md describes the summary route, the Summarise section and its view. OVERVIEW.md, .claude/repo-profile.md and the CLAUDE.md order-table row 58 were left untouched on purpose (D-19).
Decisions: none; the text follows the Step exactly.
Deviations: None.
Files changed: CLAUDE.md (modified), Reference.md (modified), e2e/summaries-from-notes.spec.ts (modified)
E2E tests written: E2E-23      Passed before the change: None.
Manual checks pending: E2E-24 (SIT, real keys: summarise a course and a topic from real notes; also proves the real summary reply format, OQ-1, and timing, OQ-2; never run).

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS (warnings: none)
Tier: low
Review: none (tier low)
Findings: none
=====================================================================

=====================================================================
Completion — summaries-from-notes
Completed: 2026-12-06

Built: the Study area now has a second section, "Summarise from your notes", with a Summarise button that uses the Course and Topic chosen above. The owner gets a summary written only from their own notes (never posts), shown as plain text with the notes it used, each opening that note. A topic request searches the notes and sends only the matching pieces and the topic; a course-only request uses the course's newest searchable notes; no notes or no match says "Your notes do not cover this." with no service call. The reply is read strictly and any failure shows a plain message. One study request is counted in the study usage figures when the answer service's reply was read; refused, blank, search-decided not-covered and failed requests add nothing, and the question figures never move. Nothing is stored. The standing docs describe it. The quiz section above is unchanged.
Deviations from the spec: None.
[auto] decisions: 22 in spec.md (D-01 to D-05 are [human: intent §N]; D-22, the second section, was ruled by the orchestrator during the review round so the locked quiz spec stays untouched, and is for the owner to audit); no auto-revision was needed (one review round, spec 0.1.1).
Feature review: PASS (review 1)
Findings: none
Final verification: npm run build ok; e2e/summaries-from-notes.spec.ts 23 passed, 0 failed, 0 flaky, 0 skipped (of 23); the older Verify commands passed in each task.
Manual checks still pending: E2E-24 (SIT, real keys: summarise a course and a topic from real notes; also proves the real summary reply format, OQ-1, and the 8 s answer cap, OQ-2). Never run.
Follow-ups not in scope: readReply and takePassages are copied in the summary and quiz stores on purpose (D-09, D-18); a shared version would have to update the older pins. The host function-limit risk (OQ-3).
=====================================================================
