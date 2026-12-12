# Subscriptions tracker: decomposition

- **Intent:** `docs/requirements/subscriptions-tracker-intent.md`
- **Date:** 2026-12-12

## Restatement

The owner gets a private Subscriptions section in the admin panel that lists their paid subscriptions, totals the monthly cost per currency, shows renewals due within 7 Singapore days, folds renewals into the existing 8am daily notification (3 days before and on the day), and lets the Overview assistant propose adding, changing or deleting one (matches intent §1).

## Impact analysis

### Touched modules

| Path | read / write | Why |
| --- | --- | --- |
| `src/lib/admin/sections.ts` | write | New menu entry for Subscriptions |
| `src/app/bright-warm-greenhouse/` and `src/app/components/admin/` | write | The section screen (list, form, totals, soon marks), reached through the existing `AdminPanel` |
| `src/app/api/admin/subscriptions/route.ts` | write (new) | Owner-only store; owner check before any database call |
| `src/lib/server/` (new `subscriptionSql.ts`, store module) | write (new) | First-use table step, validation, queries; may follow `listStore.ts` / `taskSql.ts` pattern |
| `src/lib/admin/` (new rule modules for totals and next renewal) | write (new) | Browser-side rules; Singapore day only from `singaporeDay.ts` |
| `src/lib/admin/singaporeDay.ts`, `src/lib/admin/calendar.ts` | read | Singapore day and day shifting |
| `src/lib/server/dailyReminderStore.ts`, `src/app/api/admin/reminders/daily/route.ts` | write | Renewals added to the daily notification |
| `src/lib/server/reminderStore.ts`, `pushSender.ts`, `cronAuth.ts` | read | Reused unchanged (same keys, scheduler, subscriptions) |
| `src/app/api/admin/assistant/route.ts`, `src/lib/admin/assistant*.ts`, `src/lib/server/assistantStore.ts` | write | New subscription proposal kinds, checked and read-only; approve through the subscriptions route |
| `supabase/migrations/` | write (new) | One new `subscriptions` migration |
| `playwright.config.ts` | write | Stand-in key for the new table, as for the task tables |
| `CLAUDE.md`, `Reference.md`, `docs/features/OVERVIEW.md`, `e2e/repo-policy.spec.ts` | write | Route table, content-storage paragraph, isolation checks |

### New surface

- Table `subscriptions` (name, price, currency, period, renewal day, renewal month for yearly), migration plus first-use step, stand-in key `subscriptions`.
- Route `/api/admin/subscriptions/` (owner-only; GET, POST, PUT?id=, DELETE?id=).
- Admin Subscriptions section; browser rule modules for the monthly total and for the next renewal and "soon" mark.
- Renewal lines in the daily reminder text; assistant proposal kinds for subscriptions.
- Nothing persisted today for subscriptions. No new dependency, setting, scheduler or outside service.

### Migration risk

None: a new table only; no existing data is touched. Migration is idempotent (`if not exists`) and the app creates the table on first use.

### What already covers part of this

- Task board and Overview assistant give the owner-only route pattern, first-use SQL, stand-in, Singapore day helper and proposal/approve pattern.
- The daily task reminder (00:00 UTC, push keys, subscriptions, one notification per Singapore day) is extended, not replaced.
- Nothing covers subscriptions themselves.

## Slices

| Slug | Title | User goal | Intent lines served | Scenarios (est.) | Depends on | Needs (intent §4) |
| --- | --- | --- | --- | --- | --- | --- |
| `add-subscriptions` | Subscriptions section: add and list | Open a private Subscriptions section and add a subscription that is still there after a reload | §1; §5 owner-only, no public data, server validation, 375px/theme; DoD 1, 2, 9 | 7 | none | new `subscriptions` table (approved) |
| `change-and-delete-subscriptions` | Change or delete a subscription | Correct a subscription, or remove a cancelled one after confirming | §5 never removed except by confirmed delete; DoD 3 | 5 | `add-subscriptions` | none |
| `subscription-monthly-totals` | Monthly total per currency | See what is spent each month per currency, yearly plans at a twelfth | §1; §5 never mix currencies; DoD 4 | 4 | `add-subscriptions` | none |
| `subscription-renewals-coming-up` | Next renewal and coming-up-soon mark | See each next renewal date and which fall within 7 Singapore days, with short months handled | §1; DoD 5, 6 | 5 | `add-subscriptions` | none |
| `subscription-renewal-reminders` | Renewals in the daily notification | Be told 3 days before and on the day a subscription renews | §1; §5 reminder only on those two days, one notification per day, no new setting/scheduler; DoD 7 | 6 | `subscription-renewals-coming-up` | extends existing reminder (approved) |
| `assistant-manages-subscriptions` | Assistant adds, changes or deletes a subscription | Ask the Overview assistant and approve or reject the proposal | §1; §5 assistant never saves without Approve, delete confirmation, only typed text leaves; DoD 8 | 7 | `add-subscriptions`, `change-and-delete-subscriptions` | none (existing Anthropic key and model) |

## Run order

| # | Slug | Why here | Status |
| --- | --- | --- | --- |
| 1 | `add-subscriptions` | Carries the table, owner-only route, menu entry and form that every other slice sits on | pending |
| 2 | `change-and-delete-subscriptions` | Completes the store the assistant saves through; proves the confirmed-delete rule | pending |
| 3 | `subscription-monthly-totals` | Needs rows to total; independent of renewals | pending |
| 4 | `subscription-renewals-coming-up` | Introduces the next-renewal rule (month-end) that the reminder reuses | pending |
| 5 | `subscription-renewal-reminders` | Needs the next-renewal rule and extends the daily reminder | pending |
| 6 | `assistant-manages-subscriptions` | Last: needs add, change and delete routes to save through | pending |

All six are placed after the last existing row (88) of the `CLAUDE.md` order table.

## Coverage of the intent

| Intent line (§5 constraint or §6 definition of done) | Slice(s) |
| --- | --- |
| §5 refused before any database call for anyone but the owner | `add-subscriptions` (route), re-proved in `change-and-delete-subscriptions` |
| §5 no data on public pages or outside services, not in Publish/Not live | `add-subscriptions`, `assistant-manages-subscriptions` (only typed text sent) |
| §5 assistant never saves or deletes without Approve and confirmation | `assistant-manages-subscriptions` |
| §5 removed only by confirmed delete | `change-and-delete-subscriptions` |
| §5 never add different currencies | `subscription-monthly-totals` |
| §5 server refuses invalid currency, period, price, name, renewal day | `add-subscriptions`, `change-and-delete-subscriptions` |
| §5 reminder names a subscription only 3 days before and on the day | `subscription-renewal-reminders` |
| §5 at most one daily notification per Singapore day | `subscription-renewal-reminders` |
| §5 no new dependency, setting, service or scheduler | all slices (constraint on each) |
| §5 375px, light and dark, tokens only | `add-subscriptions`, and each slice that adds UI |
| DoD 1 section visible to owner only | `add-subscriptions` |
| DoD 2 add and persist | `add-subscriptions` |
| DoD 3 change, confirmed delete, cancel keeps | `change-and-delete-subscriptions` |
| DoD 4 SGD 10 monthly + SGD 120 yearly = 20, USD separate | `subscription-monthly-totals` |
| DoD 5 within 7 days marked, 8 days not | `subscription-renewals-coming-up` |
| DoD 6 day 31 on last day of short month | `subscription-renewals-coming-up` |
| DoD 7 notification names it 3 days before and on the day only | `subscription-renewal-reminders` |
| DoD 8 assistant proposal, Approve, Reject | `assistant-manages-subscriptions` |
| DoD 9 no public page contains a name | `add-subscriptions`, `assistant-manages-subscriptions` |

## Decisions

1. [human: intent §2.4] Currencies are SGD, USD, EUR, GBP, MYR, AUD, JPY only. Why: the intent rules it.
2. [auto] Slice split: six vertical slices (add/list, change/delete, totals, renewals, reminders, assistant) rather than one large section slice. Why: each is demonstrable in the app and stays within the sizing tests.
3. [auto] The next-renewal rule (month-end fallback, Singapore days) lives in one browser-safe module introduced in slice 4 and reused by the reminder server code. Why: one rule, so the screen and the notification cannot disagree.
4. [auto] A yearly plan's renewal is a day and month; 29 February falls on 28 February in non-leap years. Why: follows the intent's last-day-of-month rule.
5. [auto] Prices are stored as whole minor units or a decimal with two places, non-negative; zero is allowed, missing or negative refused. Why: the intent refuses only negative or missing; the simplest option for few rows.
6. [auto] Delete follows the Tasks pattern (confirm in panel, permanent, 404 if already gone). Why: the intent says a delete asks for confirmation and is permanent.
7. [auto] The reminder's text lists subscription names in the push body only (an owner-only channel), while the cron route's reply still says one word and never a title or date. Why: intent §8 keeps the reply naming nothing; the notification must name the subscription (DoD 7).
8. [auto] On a day with renewals and no due tasks, the notification is sent for renewals alone; on a day with neither, none is sent. Why: the intent rules it; the one-per-Singapore-day guard is the existing `reminder_runs` mechanism.
9. [auto] The Overview assistant gets three proposal kinds (`subscription-add`, `subscription-edit`, `subscription-delete`) built like the certification kinds, with the server only reading. Why: follows the existing pattern in intent §8.
10. [auto] Subscriptions are excluded from Publish, global search, Ask, menu counts and the Overview cards. Why: intent §3 non-goal.
11. [auto] Totals are computed in the browser from the list, as the burndown and My tasks card are. Why: no new route or table needed; a total uses the yearly price divided by 12 and is shown to two decimals.

## Human-only

- Checking a real renewal notification arrive on the owner's phone (the reminder settings are already set by the owner).

## Rejected splits

- A "table and route foundation" slice with no screen: not demonstrable by the owner, so merged into `add-subscriptions`.
- Separate "add" and "list" slices: an added subscription is only observable by listing it.
- Reminder text split from the daily route change: one behaviour, one slice.

## Open findings

None.
