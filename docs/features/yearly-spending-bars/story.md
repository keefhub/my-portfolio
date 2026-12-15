# Yearly Spending Bars

```gherkin
Feature: See the year's spending month by month
  As the site owner
  I want to choose a year and see a stacked bar for each month with my income as a line
  So that I can see which months were heavy and how my spending changes over the year

  Scenario: Owner sees the bars for the current year with income set
    Given the owner is signed in and has opened the Subscriptions section
    And the monthly income is SGD 5000.00
    And the subscriptions cost SGD 100.00 a month
    And the card "Visa" in SGD has SGD 1200.00 recorded for "March 2026" and SGD 5500.00 for "July 2026"
    And cash has SGD 300.00 recorded for "March 2026"
    When the yearly bar chart appears
    Then the chart should be set to the current year in Singapore
    And the chart should show one bar for each month from January to December
    And the "March" bar should be stacked from "Subscriptions" SGD 100.00, "Visa" SGD 1200.00 and "Cash" SGD 300.00
    And the income should be drawn as a line at SGD 5000.00 across the year
    And the "July" bar should stand above the income line
    And the pie of subscriptions by tag should show what it showed before

  Scenario: Owner chooses a year in which nothing was recorded
    Given the owner has opened the Subscriptions section with the monthly income set
    And no amount is recorded for any card or for cash in "2025"
    And the year choice offers every year from 2000 to 2100
    When the owner chooses "2025" for the bar chart
    Then every month from January to December should have a bar of only "Subscriptions"
    And each card and "Cash" should be listed as "Not recorded" for that year

  Scenario: A card in another currency is named as not included
    Given the monthly income is SGD 5000.00
    And the card "Amex" is in USD and has USD 400.00 recorded for "March 2026"
    When the yearly bar chart appears
    Then no bar should include "Amex"
    And the section should say "Amex" is not included because it is not in SGD
    And no figure on the chart should add or convert USD to SGD

  Scenario: Owner has not set an income
    Given no monthly income is set
    And the card "Visa" in SGD has SGD 200.00 recorded for "March 2026"
    When the yearly bar chart appears
    Then the chart should show the monthly bars with their amounts
    And the chart should have no income line
    And the section should say "Income is not set"

  Scenario: The year's spending cannot be loaded
    Given the owner has opened the Subscriptions section
    And the recorded spending cannot be read
    When the yearly bar chart appears
    Then the owner should see a message that the spending could not be loaded
    And the chart should not be drawn with zero amounts

  Scenario: The bar chart fits a phone screen in both themes
    Given the owner has opened the Subscriptions section on a screen 375 pixels wide
    When the yearly bar chart appears in the light theme
    And the owner switches to the dark theme
    Then the chart, its year choice and its list of amounts should show in both themes
    And the page should not scroll sideways

  Scenario: Spending figures stay private
    Given the owner has cards and monthly amounts recorded
    When a visitor opens the public pages, the feed and the sitemap
    Then no card, amount or chart should appear on any of them
    And pressing Publish should list no card or amount as not live
```

## Assumptions

1. The chart has its own year choice. It opens on the current year in Singapore and does not follow the month chosen in the entry area or on the pie. [human: intent §8]
2. A bar is stacked in this order from the bottom: Subscriptions, each card in the order the cards were added, Cash. A source with nothing recorded, or with a total of 0, adds no segment. A month in which nothing is recorded still has its bar, holding only the subscriptions. [human: intent §6]
3. The chart's currency is the income's currency; with no income set it is SGD, because cash is in SGD when no income is set. Cards and subscriptions in other currencies are named as not included, as on the pie, and are never added or converted. [human: intent §2.4, §5]
4. Every month shows today's subscriptions, a yearly price counted as a twelfth, since no subscription history is kept. [human: intent §8]
5. The income line is the one monthly income, drawn at the same height for every month, because no income history is kept. A month whose spending is above it shows its bar above the line; no further message is shown for such a month. [human: intent §2.4, §3]
6. With no income set, the chart shows the bars, no line, and says "Income is not set". A failure to read the income keeps the existing "could not be loaded" wording of the tag pie and draws no line. [auto]
7. A year in which the spending cannot be read shows a message and no chart, never bars of zeros. [auto]
8. The year choice offers every year from 2000 to 2100, the same range as the entry slice's month picker, so any year with a recorded amount can be viewed; it opens on the current year in Singapore. A year with nothing recorded is a plain choice that shows the subscriptions bars. [auto]
9. The chart is worked out in the browser from the loaded subscriptions, income, cards and amounts, and redraws when any of them changes while the section is open. It stores nothing. [auto]
10. Only the Subscriptions section shows this chart, drawn by Recharts and loaded only when the section has something to draw, under the standing Recharts-importer amendment made by the monthly-budget-pie slice (its `[human: intent §4]` assumption). No public page loads it. [human: intent §4]
11. Sweep of the edge-case categories. Empty and zero state: scenarios 2 and 4. Boundaries: January and December are both always drawn; the amount limits belong to the entry slice. Invalid input: N/A, the only input is the year choice, which offers only years. Duplicates: N/A, a source appears once in a month. State and lifecycle: a deleted card or a changed income is picked up on the next redraw (assumption 9). Persistence failure: scenario 5. Navigation: N/A, a reload returns to the current year and nothing needs saving. Offline and time: the current year is the Singapore year, so the year changes on 1 January in Singapore. Presentation: scenario 6, and a long card name wraps in the list. Permissions: scenario 7 and the owner-only routes of the earlier slices. [auto]

## Out of Scope

- Changing the existing pie of subscriptions by tag, its filter or the monthly totals
- The monthly budget pie (the previous slice)
- Splitting spending into categories, or listing transactions
- Converting or adding amounts of different currencies
- An income that differs by month
- Budget limits, alerts or reminders
- Managing cards or amounts from the Overview assistant

## Deferred

- None.
