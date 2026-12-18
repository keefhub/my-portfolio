# Offset friends' repayments against a card bill: intent acceptance
- **Intent:** `docs/requirements/spending-friend-offsets-intent.md`
## Coverage
| Intent line | Outcome (one line) | Test id | Kind |
| --- | --- | --- | --- |
| §5.1 | The entered bill is never changed by adding, changing or deleting an offset (UI reads 300, stored 30000 throughout) | E2E-ACC-03 | automated (negative) |
| §5.2 | No card or Cash slice, bar segment or total is below zero, however large the offsets | E2E-ACC-04 | automated (negative) |
| §5.3 | An offset lowers only its own card or Cash in its own month | E2E-ACC-05 | automated (negative) |
| §5.4 | An offset on a USD card stays in USD, is not drawn in the SGD charts, and is never converted or added | E2E-ACC-09 | automated (negative) |
| §5.5 | Every offset read and write is refused for signed-out and non-owner callers before the body or any database call | E2E-ACC-07 | automated (negative) |
| §5.6 | Offsets are not on any public page, feed or sitemap, not in Publish, the Overview, menu counts, search or Ask, and nothing is sent to the search or answer service | E2E-ACC-08, E2E-ACC-11 | automated (negative) |
| §5.7 | Monthly totals and the spend pie by tag read exactly as before | E2E-ACC-10 | automated (negative) |
| §5.8 | The assistant proposes nothing about offsets, and no assistant code mentions them | E2E-ACC-11 | automated (negative) |
| §6.1 | The owner adds an offset (note, amount, card or Cash, month) and sees it listed for the month | E2E-ACC-01 | automated |
| §6.2 | The owner changes and deletes an offset; the result persists after a reload | E2E-ACC-02 | automated |
| §6.3 | A bill of 300 with an offset of 80 draws 220 in the pie and the bars, and the bill still reads 300 | E2E-ACC-03 | automated |
| §6.4 | Offsets larger than the bill draw 0, never negative | E2E-ACC-04 | automated |
| §6.5 | An offset on one card or month leaves every other card and month unchanged | E2E-ACC-05 | automated |
| §6.6 | Deleting a card removes its offsets; other cards' offsets remain | E2E-ACC-06 | automated |
| §6.7 | Signed-out or non-owner callers get no offset data from any method of the route | E2E-ACC-07 | automated |
| §6.8 | The public site shows nothing about offsets, also after Publish | E2E-ACC-08 | automated |
| §7.1 | Merging the pull request | — | manual: a human action, not observable by a test |
| §7.2 | Look of the offsets list on a phone (375 px) and in dark mode | — | manual: visual judgement |
## Test fixes
None.
## Open findings
None.
