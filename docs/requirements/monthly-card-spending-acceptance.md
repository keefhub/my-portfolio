# Monthly credit card and cash spending: intent acceptance

- **Intent:** `docs/requirements/monthly-card-spending-intent.md`

## Coverage

| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | The owner adds a card with a name and currency, renames it and deletes it after a confirmation, and each change survives a reload | E2E-ACC-01 | automated |
| §6.2 | The owner records and later changes a month's total for a card and for cash, and the amounts survive a reload | E2E-ACC-02 | automated |
| §6.3 | Deleting a card with recorded months asks first; after confirming the card and its amounts are gone and the other card's and Cash's amounts are unchanged | E2E-ACC-03 | automated |
| §6.4 | The month's pie has Subscriptions, one slice per card, Cash and Left over, each with amount and share | E2E-ACC-04 | automated |
| §6.5 | A card in another currency is not in the pie or the bars and is named as not included | E2E-ACC-05 | automated |
| §6.6 | Over income: no Left over slice and the overspend is stated; no income: spending is shown and income is said not to be set | E2E-ACC-06 | automated |
| §6.7 | The year shows a bar for each month January to December, stacked, with the income line; an empty month shows only its subscriptions | E2E-ACC-07 | automated |
| §6.8 | A signed-out or non-owner request to the cards or monthly amounts is refused | E2E-ACC-08 | automated |
| §6.9 | At 375 px in both themes the section and both charts show with no sideways scrolling | E2E-ACC-09 | automated |
| §5.1 | Non-owner requests are refused before any database call and reveal nothing | E2E-ACC-08 | automated (negative) |
| §5.2 | No card, amount or chart data on public pages, feeds, sitemap, Publish, Not live, global search, Ask, menu counts, Overview, public scripts or any outside request | E2E-ACC-10, E2E-ACC-11 | automated (negative) |
| §5.3 | No total, slice, bar or Left over adds amounts of different currencies and nothing is converted | E2E-ACC-12 | automated (negative) |
| §5.4 | The server refuses bad amounts, empty or over-long card names and currencies outside the seven; the section shows why and stores nothing | E2E-ACC-13, E2E-ACC-14 | automated (negative) |
| §5.5 | A card's amounts are removed only on a confirmed delete (the question and Cancel remove nothing) | E2E-ACC-03 | automated (negative) |
| §5.6 | Cash cannot be deleted, renamed or added as a card, and keeps its amounts when a card is deleted | E2E-ACC-15 | automated (negative) |
| §5.7 | The subscriptions, tags, tag filter, income, monthly totals and tag pie look and behave as before while cards and amounts exist | E2E-ACC-16 | automated (negative) |
| §5.8 | No new dependency, setting, outside service or scheduler; Recharts imported only by the chart files; new tables owner-only | E2E-ACC-17 | automated (negative) |
| §5.9 | 375 px with no sideways scrolling in both themes; only tokens from `globals.css` | E2E-ACC-09, E2E-ACC-18 | automated (negative) |
| §7 | No human-only items | — | manual: none exist (no secret or setting is added; the owner merges the pull request) |

## Test fixes

None.

## Open findings

None.
