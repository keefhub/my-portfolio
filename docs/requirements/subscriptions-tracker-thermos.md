# Thermos review: subscriptions-tracker

Reviewers: thermo-nuclear-review (bugs, security, rules) and thermo-nuclear-code-quality-review (maintainability), run headlessly on `origin/develop...HEAD`.

## Round 1

Reports: `.run-logs/subscriptions-tracker/thermos-1-bugs.md`, `.run-logs/subscriptions-tracker/thermos-1-quality.md`.

| # | Finding | Raised by | Class | Reason | Outcome |
| --- | --- | --- | --- | --- | --- |
| 1a | `subscriptionStore.ts` repeats the stand-in and SQL paths in add/change/remove and writes the row-to-column mapping three times | quality | blocking | Marked blocking by the reviewer | fixed in d24a5c5 (change-and-delete-subscriptions Step 1; one mapping, one write helper, one save path; gate MECH: PASS; the five affected specs pass run one by one) |
| 1b | The subscriptions store does not use the generic `createListService` / `createHttpListStore` | quality | note | Re-sorted: the generic list service records saved versions and keeps a manual order, while intent and CLAUDE.md say a subscription change keeps no saved version and the list is ordered by name; a separate store is the intended shape. The duplication inside it is 1a | note |
| 1c | `readSubscription` (browser) and `readStored` (server) both validate the same fields | quality | note | Every browser store in the panel validates what the wire sends; the two run on opposite sides of the network | note |
| 2 | `assistantClient.ts` adds a fourth copy-pasted reply reader, reuses note-named id helpers for subscriptions, and `readReply` chains five readers; `AssistantChat.tsx` adds a fifth branch | quality | blocking | Listed under Blocking by the reviewer | fixed (assistant-manages-subscriptions Step 2): neutral `isEntryId`/`isOptionalText` helpers, a `SECTION_READERS` table keyed by kind prefix in `readReply`, one `section` entry and `SECTION_CARDS` table in `AssistantChat.tsx`; the `problems` re-check against `checkSubscription` kept; gate MECH: PASS (high tier, round 2 stands in for its risk review); 8 assistant specs and the acceptance spec pass run one by one |
| 3 | `dailyReminder.ts`: "renews in 3 days" hard-coded beside `RENEWAL_REMINDER_DAYS` | quality | note | Maintainability only | note |
| 4 | `dailyReminderStore.ts`: `Promise.resolve().then(...)` wrapper; a failed subscriptions read is swallowed silently | quality, bugs | note | The fallback is the spec's decision (the task part still goes out); both reviewers mark it a note | note |
| 5 | `subscriptionClock.ts` reads the Tasks time route for the clock | quality | note | Documented choice in CLAUDE.md | note |
| 6 | `SubscriptionsSection.tsx`: many state values, near-copy reset code, `Notice_` name, `fieldOf()` split | quality | note | Maintainability only | note |
| 7 | `subscriptionTotals.ts`: rounding written inline | quality | note | Maintainability only | note |
| 8 | `subscriptionRenewal.ts`: string slicing, `today` unvalidated | quality | note | Reviewer: fine given callers | note |
| 9 | Check constraints duplicated in `subscriptionSql.ts` and the migration | quality | note | Required by CLAUDE.md until the runtime step is retired | note |
| 10 | Reminder body carries subscription names through the browser push service | bugs | note | Allowed by intent §2.4 and CLAUDE.md | note |
| 11 | Stale follow-up about E2E-02 in `docs/features/add-subscriptions/log.md:131` | bugs | note | The test passes; the log line is history | note |
