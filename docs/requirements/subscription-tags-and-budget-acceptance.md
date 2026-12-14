# Subscription tags and monthly budget: intent acceptance

- **Intent:** `docs/requirements/subscription-tags-and-budget-intent.md`

## Coverage

| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §6.1 | The owner creates, renames and deletes a tag, and each change survives a reload | E2E-ACC-01 | automated |
| §6.2 | The owner gives a subscription a tag or removes it, and the list shows it after a reload | E2E-ACC-02 | automated |
| §6.3 | The filter shows only one tag's subscriptions, clearing shows all, nothing changed | E2E-ACC-03 | automated |
| §6.4 | Deleting a tag in use leaves its subscriptions listed as Untagged | E2E-ACC-04 | automated |
| §6.5 | The owner sets the monthly income and currency, and it survives a reload | E2E-ACC-05 | automated |
| §6.6 | The pie has a slice per used tag, Untagged and Left over, each with amount and share | E2E-ACC-06 | automated |
| §6.7 | A subscription in another currency is not in the pie and is named as not in this chart | E2E-ACC-07 | automated |
| §6.8 | Over income: no Left over and the overspend shown; no income: spend by tag and "Income is not set" | E2E-ACC-08 | automated |
| §6.9 | A signed-out or non-owner request to tags or income is refused | E2E-ACC-09, E2E-ACC-10 | automated |
| §6.10 | At 375 px in both themes the section and chart show with no sideways scrolling | E2E-ACC-18 | automated |
| §5.1 | Non-owner requests are refused before any database call, revealing nothing | E2E-ACC-09, E2E-ACC-10 | automated (negative) |
| §5.2 | No tag, income or chart data on public pages, feeds, Publish, search, Ask, counts, Overview or outside services | E2E-ACC-14, E2E-ACC-15, E2E-ACC-16 | automated (negative) |
| §5.3 | A filter never changes, moves or deletes a subscription | E2E-ACC-03 | automated (negative) |
| §5.4 | Deleting a tag never deletes a subscription | E2E-ACC-04 | automated (negative) |
| §5.5 | A subscription never has more than one tag | E2E-ACC-12 | automated (negative) |
| §5.6 | No figure adds amounts of different currencies; nothing is converted | E2E-ACC-07, E2E-ACC-13 | automated (negative) |
| §5.7 | The server refuses a negative, non-numeric or out-of-list-currency income | E2E-ACC-11 | automated (negative) |
| §5.8 | No new dependency, setting, outside service or scheduler | E2E-ACC-17 | automated (negative) |
| §5.9 | 375 px with no sideways scrolling, both themes, tokens only | E2E-ACC-18, E2E-ACC-19 | automated (negative) |

## Test fixes

None.

## Open findings

None.
