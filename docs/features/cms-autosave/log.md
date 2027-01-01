=====================================================================
Task 1 — The wait constant and the debounce hook
Completed: 2026-11-30      Commit: 53dbb40

Summary: AUTOSAVE_DELAY_MS = 2000 in saveState.ts; useAutosave.ts arms a wait while enabled (also on mount), restarts on a version change, and clears it on cancel, disable or unmount without calling onDue.
Decisions: timer and onDue kept in refs; cancel is a stable callback used as the arming effect's cleanup, so a new onDue per render does not restart the wait.
Deviations: the Step's Stop-if expected e2e/cms-autosave.spec.ts absent; the test author had created it for this Step, as dispatched.
Files changed: src/lib/admin/saveState.ts (modified), src/app/components/admin/useAutosave.ts (added), e2e/cms-autosave.spec.ts (added)
E2E tests written: E2E-18.      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: low
Review: none (low tier)
=====================================================================
=====================================================================
Task 2 — List editors autosave an existing entry
Completed: 2026-11-30      Commit: 8d92f04

Summary: ListEditor autosaves an edit-mode form after AUTOSAVE_DELAY_MS through store.update, keeping the form open; refused autosaves set only field messages, failed ones show the Save sentence; neither re-arms until the next change; Save cancels the wait, waits for a flight and skips a write whose content the flight already stored; saveNow follows the same rule. 15 tests (plus E2E-18) pass; cms-editor-save-state 26 pass.
Decisions: draft, baseline and form mirrored into refs by the existing openFormRef effect; may-autosave = ready, edit form, draft and baseline present, content differs; Save cancels the wait even when its own check then refuses.
Deviations: None.
Files changed: src/app/components/admin/ListEditor.tsx (modified), e2e/cms-autosave.spec.ts (modified)
E2E tests written: E2E-01, 03–11, 14–17, 19.      Passed before the change: E2E-09, E2E-15 (negative: nothing sent)
Manual checks pending: None.

Attempts: 2
Auto-revisions: None.
Mechanical gate: FAIL then PASS — E2E-07 setup poll hung: projectsSection() read textContent of an absent (hidden-when-empty) section with no timeout; test author fixed the helper only (returns "" when absent); E2E-07 3/3, file 16/16
Tier: high
Review: PASS (pipeline-risk-reviewer)
Findings: vacuous-test | note | logged | E2E-10's first half would pass without autosaveWait.cancel() in saveContent (a successful Save closes the form, which clears the wait anyway); the in-flight half does catch it
Findings: edge-case | note | logged | Save's identical-content skip compares content only, not entry id/mode; a different form with identical content during a sub-second flight would skip its write (not realistic)
Findings: edge-case | note | logged | Leave without saving during a flight cannot cancel the flight; the content is still stored (matches the spec's wording)
Findings: edge-case | note | logged | an edit during a busy Save that then fails waits for the next edit before autosaving (fails safe)
=====================================================================
=====================================================================
Task 3 — The Profile editor autosaves a stored profile
Completed: 2026-11-30      Commit: 6ceb600

Summary: ProfileEditor autosaves after AUTOSAVE_DELAY_MS only when the profile exists; success sets saved to the sent form and keeps the form; refusals and failures never re-arm; Save cancels the wait, waits for a flight and skips an identical write. E2E-02, 12, 13 pass; cms-autosave + cms-editor-save-state 45 pass.
Decisions: loadRef (kept current by an effect) and inflightRef { promise, sent } mirror ListEditor; Save cancels the wait right after its savingRef guard and waits for a flight after setting saving.
Deviations: None.
Files changed: src/app/components/admin/ProfileEditor.tsx (modified), e2e/cms-autosave.spec.ts (modified)
E2E tests written: E2E-02, E2E-12, E2E-13.      Passed before the change: none
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: PASS
Tier: high
Review: PASS (pipeline-risk-reviewer)
Findings: edge-case | note | logged | loadRef lags an uncommitted setLoad: a waiting autosave after a successful one can send one redundant identical PUT when the draft was typed away and back (nothing lost, no loop)
=====================================================================
=====================================================================
Task 4 — Update the earlier editor-side specs where autosave blocks a step
Completed: 2026-11-30      Commit: (this log entry; no code or test change)

Summary: No edit was needed. After `npm run build`, the eight earlier editor-side spec files ran serially with one retry: 233 passed, 0 failed, 0 flaky (of 233; --list 233). No test there sees an edit stored that it expected unsaved, so Decision 1's page.route line was added nowhere.
Decisions: None.
Deviations: None.
Files changed: None.
E2E tests written: None new.      Passed before the change: n/a
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: FAIL DIFF (the working tree has no changes) — expected for a verify-only Step whose files needed no edit; warnings MANIFEST eight listed specs untouched — cleared, they pass unchanged (233/233)
Tier: low
Review: none (low tier)
Counts (unchanged): cms-editor-save-state 26 tests/176 expect( lines; cms-panel-shell 24/160; cms-entry-lists 25/225; cms-reorder-entries 24/124; cms-global-search 36/208; owner-edits-profile 30/251; owner-google-sign-in 33/185; owner-uploads-images 35/443
=====================================================================
=====================================================================
Task 5 — Update the earlier entry-editor and preview specs where autosave blocks a step
Completed: 2026-11-30      Commit: (this log entry; no code or test change)

Summary: No edit was needed. After `npm run build`, the six earlier entry-editor and preview spec files ran serially with one retry: 178 passed, 0 failed, 0 flaky (of 178; --list 178). Their steps act within the 2 s wait, so no autosave stores an edit they expect unsaved.
Decisions: None.
Deviations: None.
Files changed: None.
E2E tests written: None new.      Passed before the change: n/a
Manual checks pending: None.

Attempts: 1
Auto-revisions: None.
Mechanical gate: not run to a PASS — FAIL DIFF is expected for a verify-only Step with no edit (as Task 4)
Tier: low
Review: none (low tier)
Counts (unchanged): blog-posts 34 tests/404 expect(; certifications 34/444; experience 29/340; projects 30/368; tech-stack 34/555; previews 17/186
Findings: test-gap | note | logged | the earlier "nothing is kept after Cancel or a reload" tests pass only because they act inside the 2 s wait; the new spec's E2E rows cover what happens after it
=====================================================================
=====================================================================
Task 6 — Update the publish, hosting and migration specs; the guards; the documentation
Completed: 2026-11-30      Commit: e0ff1fe

Summary: E2E-20 and E2E-21 written; Reference.md gains a useAutosave entry and the ProfileEditor and ListEditor text now describe autosave. The nine earlier publish, hosting and migration specs needed no edit: 185 of 185 passed serially with one retry and the two pre-existing exclusions (--list 187). cms-autosave.spec.ts 21 passed; typecheck clean.
Decisions: None beyond the spec.
Deviations: None.
Files changed: e2e/cms-autosave.spec.ts (modified), Reference.md (modified)
E2E tests written: E2E-20, E2E-21.      Passed before the change: E2E-21 (guards a spec that already satisfies it)
Manual checks pending: None.

Attempts: 2
Auto-revisions: None.
Mechanical gate: FAIL then PASS — SILENCED: E2E-21's needle list held the skip/only markers literally; the test author split each needle by concatenation (same needles, assertions and title)
Tier: low
Review: none (low tier)
Findings: carried-rule | note | logged | a guard test must never hold the skip/fixme/only markers literally (concatenate or use a regex)
=====================================================================
Completion — cms-autosave
Completed: 2026-11-30

Built: an edit to an existing entry, post, tech stack category or a stored profile saves itself 2 seconds after the owner stops typing (AUTOSAVE_DELAY_MS, useAutosave). The form stays open and editable; the indicator shows "Saved" when stored. A new entry or a profile never stored waits for its first Save. A refused autosave shows the field messages, a failed one the same sentence Save shows; neither retries until the next change. Save cancels the wait, waits for an autosave in flight and skips a write whose content it already stored. Drafts stay drafts; the public site changes only after Publish.
Deviations from the spec: None. Tasks 4 and 5 needed no edit (earlier specs pass unchanged).
[auto] decisions: 17 lines tagged [auto] in spec.md.
Feature review: PASS
Findings: edge-case | note | logged | Save's identical-content skip compares content only, not entry id/mode (not realistic with one open form)
Findings: edge-case | note | logged | ProfileEditor loadRef lag can send one redundant identical PUT (nothing lost, no loop)
Findings: vacuous-test | note | logged | E2E-10's first half would pass without cancel() in Save; its in-flight half catches it
Findings: test-gap | note | logged | earlier "nothing kept after Cancel or reload" tests act inside the 2 s wait, so they pass trivially; the new spec covers after the wait
Findings: edge-case | note | logged | Leave without saving during an autosave already sending does not stop it; that edit is stored (spec wording allows it)
Final verification: npm run build ok; e2e/cms-autosave.spec.ts 21 passed, 0 failed, 0 skipped. Earlier specs: 233 (Task 4), 178 (Task 5), 185 of 185 with the two pre-existing exclusions (Task 6), all unchanged; cms-editor-save-state 26 pass.
Manual checks pending: None.
Follow-ups: compare entry id in Save's skip; hold the Save in E2E-10's first half to make it bite.
=====================================================================
