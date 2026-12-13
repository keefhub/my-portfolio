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

## Round 2

Reviewed the diff after d24a5c5 and 4114928 (input `.run-logs/subscriptions-tracker/thermos-2-input.md`; reports `thermos-2-bugs.md`, `thermos-2-quality.md`). Round 2 fixes nothing.

Round 1 blocking findings: 1a resolved (both reviewers); 2 resolved in `assistantClient.ts` (both reviewers), and the `AssistantChat.tsx` branching is reduced to one, but the table that replaced it raised R2-1. The bugs reviewer found no change in behaviour from either refactor (same accepted and rejected reply kinds, same stand-in and SQL writes, 404 kept on a missing row) and no blocking finding; typecheck and lint clean.

| # | Finding | Reviewer | Class | Reason | Outcome |
|---|---------|----------|-------|--------|---------|
| R2-1 | `AssistantChat.tsx:44-51,86-89`: `SECTION_CARDS` is cast `as unknown as Record<string, ComponentType<SectionCardProps>>`, hiding that each card takes a narrower reply than the section union, and the card is picked by the kind's prefix with nothing type-checking the convention; a new or renamed section compiles and fails at render. The code before 4114928 was type-safe. Suggested fix: narrowing guards or a `switch` on kind, each rendering its card with no cast | quality (bugs: same point as a note) | blocking | Marked blocking by the quality reviewer; a loss of compile-time checking the refactor itself introduced, with no requirement that justifies it | open after round 2; fixed at the owner's request (see Owner follow-up) |
| R2-2 | `assistantClient.ts:498-540`: `readReply` mixes the prefix table with eight inline `kind ===` branches | quality | note | Maintainability only | note |
| R2-3 | `assistantClient.ts:491-501`: `SECTION_READERS` typed `Record<string, …>`, guarded only by `Object.hasOwn` | quality | note | The guard is present and correct (bugs reviewer) | note |
| R2-4 | `AssistantChat.tsx:53-55`: `sectionNote` probes `"proposal" in reply` / `"edit" in reply` instead of a discriminant | quality | note | Goes away with R2-1's fix | note |
| R2-5 | `subscriptionStore.ts:164,170`: stand-in record passed as untyped `unknown` | quality | note | Maintainability only | note |
| R2-6 | `subscriptionStore.ts:92-94`: `toParams` column order must match the SQL by position, with no comment | quality | note | Maintainability only | note |
| R2-7 | `subscriptionStore.ts:27`: header comment says "list and add" but the service also changes and removes | quality | note | Comment only | note |
| R2-8 | `change-and-delete-subscriptions.spec.ts` is the spec that exercises the refactored store paths | bugs | note | It was run after d24a5c5: 14/14 | note |

Round 1 notes 1b, 1c and 3-11 are unchanged in severity.

Result: stop (round 2)

## Owner follow-up

After the stop, the owner asked for R2-1 to be fixed. `AssistantChat.tsx` now narrows on `reply.kind`, with `switch` statements and exhaustive `never` defaults in `isSectionReply`, `sectionNote` and `SectionCard`. The `SECTION_CARDS` table, its cast and the prefix lookup are gone. A new or renamed section kind is now a compile error, and a made-up kind is rejected by the guard instead of failing at render.

- Gate: `check:task -- assistant-manages-subscriptions 2` MECH: PASS. The tier is high, so an independent risk review ran on the diff: PASS, no findings.
- Checks: typecheck, lint and build are clean. Run one by one, these specs pass: assistant-manages-subscriptions 29/29, assistant-writes-study-notes 30/30, assistant-drafts-blog-posts 29/29 and subscriptions-tracker-acceptance 28/28.
- No blocking finding is left open. The notes stay as listed.

Result: pass
