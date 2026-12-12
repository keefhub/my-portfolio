# Subscriptions tracker: intent acceptance
- **Intent:** `docs/requirements/subscriptions-tracker-intent.md`
- **Spec:** `e2e/subscriptions-tracker-acceptance.spec.ts` (run: `npx playwright test e2e/subscriptions-tracker-acceptance.spec.ts` against the built site)

## Coverage
| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | The owner sees and opens Subscriptions; a visitor or another Google account sees no menu entry and no data | E2E-ACC-01 | automated |
| §6.2 | The owner adds a subscription (all five values, monthly and yearly) and it is still there after a reload | E2E-ACC-03 | automated |
| §6.3 | The owner changes a subscription and the change survives a reload | E2E-ACC-06 | automated |
| §6.3 | A delete happens only after confirming; Cancel keeps the subscription, also after a reload | E2E-ACC-07 | automated |
| §6.4 | SGD monthly 10 plus SGD yearly 120 shows SGD 20.00; a USD plan adds its own total and leaves SGD unchanged | E2E-ACC-09 | automated |
| §6.5 | Renewing today or within 7 Singapore days is marked "Coming up soon"; 8 days is not | E2E-ACC-11, E2E-ACC-12 | automated |
| §6.6 | A monthly plan on day 31 shows the last day of a shorter month (30 Apr, 28 Feb, 29 Feb) | E2E-ACC-13 | automated |
| §6.7 | The daily reminder names the subscription 3 days before and on the renewal day, not on other days | E2E-ACC-14 | automated |
| §6.8 | The assistant's add proposal saves nothing until Approve, then the section shows it | E2E-ACC-18 | automated |
| §6.8 | The assistant's change proposal shows before and after; Approve shows the change in the section | E2E-ACC-19 | automated |
| §6.8 | The assistant's delete proposal needs Approve and a separate confirmation before the section loses it | E2E-ACC-20 | automated |
| §6.8 | After Reject (add, change, delete) nothing changes | E2E-ACC-21 | automated |
| §6.9 | No public page, feed or sitemap contains a subscription's name, also after a change and a Publish | E2E-ACC-24 | automated |
| §5.1 | A visitor or other Google account is refused (401 or 403) on every route before any database call, with the database broken | E2E-ACC-02 | automated (negative) |
| §5.1 | The reminder route refuses anything but the scheduler's secret | E2E-ACC-17 | automated (negative) |
| §5.2 | No subscription data on public pages, scripts, Publish status, Not live list, Overview or menu counts | E2E-ACC-24, E2E-ACC-25 | automated (negative) |
| §5.2 | Only the typed instruction leaves the site; using the section sends nothing to the search or answer service | E2E-ACC-23 | automated (negative) |
| §5.2 | The reminder's reply names nothing; the push carries no price or currency and goes only to the owner's browser | E2E-ACC-17 | automated (negative) |
| §5.3 | The assistant's request writes nothing; every save needs Approve, and a delete needs the confirmation too | E2E-ACC-21, E2E-ACC-22 | automated (negative) |
| §5.4 | Only the confirmed delete removes a subscription (change, bad id, other users, failed delete, Cancel and Reject all keep it) | E2E-ACC-07, E2E-ACC-08, E2E-ACC-21 | automated (negative) |
| §5.5 | Totals never add different currencies; a currency with no subscription shows no total | E2E-ACC-10 | automated (negative) |
| §5.6 | The server refuses another currency, period, negative or missing price, empty name and invalid day, on add and on change | E2E-ACC-04 | automated (negative) |
| §5.6 | The form shows the refusal message, sends nothing and keeps what was typed | E2E-ACC-05 | automated (negative) |
| §5.7 | The reminder names a subscription on no day but 3 days before and the renewal day; changed or deleted ones are not named | E2E-ACC-15 | automated (negative) |
| §5.8 | At most one daily notification per Singapore day, renewals-only or tasks plus renewals | E2E-ACC-16 | automated (negative) |
| §5.9 | No new dependency, setting, outside service or scheduler (package files, cron, settings list, migrations) | E2E-ACC-26 | automated (negative) |
| §5.10 | The section, form and delete confirmation fit 375 px in light and dark with no sideways scroll | E2E-ACC-27 | automated (negative) |
| §5.10 | Style uses only `globals.css` tokens, with no raw colour and no `dark:` variant | E2E-ACC-28 | automated (negative) |
| §7 | A real renewal notification arrives on the owner's phone | — | manual: needs the owner's real device and push service; the test run only has a stand-in push receiver |

## Test fixes
E2E-ACC-08 (a delete that failed on the database cleared the failure switch before the request finished, so the delete succeeded), E2E-ACC-22 (the assistant stand-in checks the reply against the typed instruction, so the test now types the real instruction) and E2E-ACC-26 (the migration filter also matched the earlier push subscriptions migration) were wrong tests, not product defects; each was corrected and the full file then passed 28 of 28.

## Open findings
None.
